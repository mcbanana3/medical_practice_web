import ActionDialog from "../components/ActionDialog.jsx";
import {useEffect,useRef,useState} from "react";
import {Problem} from "./ui.jsx";
import {post} from "./client.js";

export default function BlacklistForm({target,cancel,saved,inline=false,onBusy,restoring=false}) {
 const [error,setError]=useState(null),[busy,setBusy]=useState(false),sending=useRef(false);
 useEffect(()=>{onBusy?.(busy);return()=>onBusy?.(false);},[busy,onBusy]);
 const content=<section className="staff-panel blacklist-form"><h3>{restoring?"Change to approved":"Confirm blacklist for"} {target.displayName}</h3><p>{restoring?"The active blacklist restriction will be removed and this patient will return to approved status. Future bookings will use the normal process.":"You have reviewed this patient’s profile and appointment history. Future booking requests will need administrator review and will not reserve a slot."} Existing appointments and published reviews stay unchanged.</p><Problem error={error}/><div className="staff-actions"><button type="button" disabled={busy} onClick={cancel}>{inline?"Back to patient details":"Cancel"}</button><button type="button" className={restoring?"patient-restore-confirm":"staff-button--danger"} disabled={busy} onClick={async()=>{if(sending.current)return;sending.current=true;setBusy(true);setError(null);try{const result=restoring?await post("/restrictions/"+target.restrictionId,{active:false,expectedVersion:target.restrictionVersion}):await post("/patients/"+target.patientId+"/blacklist",{expectedVersion:target.expectedVersion,...(target.reviewId?{reviewId:target.reviewId}:{}),confirmed:true});saved(result.message);}catch(failure){setError(failure);}finally{sending.current=false;setBusy(false);}}}>{busy?"Saving…":restoring?"Confirm change to approved":"Confirm blacklist"}</button></div></section>;
 return inline?content:<ActionDialog title={restoring?"Change to approved":"Blacklist patient"} onClose={cancel} busy={busy}>{content}</ActionDialog>;
}
