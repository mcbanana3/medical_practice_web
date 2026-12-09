import {useEffect,useId,useRef,useState} from "react";
import {createPortal} from "react-dom";
import "./action-dialog.css";

let locks=0,previousOverflow="",previousPadding="";

export default function ActionDialog({title,children,onClose,busy=false,size="medium",className="",eyebrow="Private workspace",externalChallenge=false}) {
 const ref=useRef(null),timer=useRef(null),closingRef=useRef(false);
 const [closing,setClosing]=useState(false);
 const titleId=useId();
 useEffect(()=>{
  const element=ref.current,opener=document.activeElement;
  if(locks++===0){
   previousOverflow=document.body.style.overflow;previousPadding=document.body.style.paddingRight;
   const gap=window.innerWidth-document.documentElement.clientWidth;
   if(gap>0)document.body.style.paddingRight=`${parseFloat(getComputedStyle(document.body).paddingRight)+gap}px`;
   document.body.style.overflow="hidden";
  }
  // Google's challenge is mounted outside its widget. A non-top-layer dialog
  // with our own backdrop keeps that external challenge interactive.
  if(externalChallenge){element.show();element.querySelector('[autofocus]')?.focus();}
  else element.showModal();
  return ()=>{
   window.clearTimeout(timer.current);element.close();
   if(--locks===0){document.body.style.overflow=previousOverflow;document.body.style.paddingRight=previousPadding;}
   if(opener instanceof HTMLElement&&opener.isConnected)opener.focus({preventScroll:true});
  };
 },[]);
 function close(){
  if(busy||closingRef.current)return;
  closingRef.current=true;setClosing(true);
  timer.current=window.setTimeout(onClose,window.matchMedia("(prefers-reduced-motion: reduce)").matches?0:160);
 }
 const dialog=<dialog ref={ref} aria-labelledby={titleId} aria-modal="true" aria-busy={busy} className={`action-dialog action-dialog--${size}${closing?" action-dialog--closing":""} ${className}`} onCancel={e=>{e.preventDefault();close();}} onKeyDown={e=>{
  if(!externalChallenge)return;
  if(e.key==="Escape"){e.preventDefault();close();}
  if(e.key==="Tab"){
   const targets=[...ref.current.querySelectorAll('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),a[href],iframe,[tabindex="0"]')].filter(node=>node.getClientRects().length);
   const first=targets[0],last=targets[targets.length-1];
   if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}
   else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}
  }
 }}>
  <header className="action-dialog-header"><div><p className="action-dialog-eyebrow">{eyebrow}</p><h2 id={titleId}>{title}</h2></div><button type="button" className="action-dialog-close" onClick={close} disabled={busy} aria-label="Close dialog" autoFocus><span aria-hidden="true">×</span></button></header>
  <div className="action-dialog-content">{typeof children==="function"?children({close}):children}</div>
 </dialog>;
 return externalChallenge?(typeof document==="undefined"?null:createPortal(<div className="public-review-layer live-reviews"><div className="public-review-backdrop" aria-hidden="true"/>{dialog}</div>,document.body)):dialog;
}
