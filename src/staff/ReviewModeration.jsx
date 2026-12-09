import ActionDialog from "../components/ActionDialog.jsx";
import { useRef, useState } from "react";
import { post, params } from "./client.js";
import {WorkspaceIcon} from "./WorkspaceShell.jsx";
import {
  useResource, Resource, Problem, dateTime
} from "./ui.jsx";

const confirmations = [
  ["authenticityConfirmed", "I checked for spam, impersonation, and fabricated content. This does not verify patient identity."],
  ["permissionConfirmed", "I checked the submitter's recorded publication consent."],
  ["privacyChecked", "I checked for medical/confidential information and other people's personal details."],
  ["neutralModerationConfirmed", "I applied neutral criteria, not whether the feedback is positive or negative."]
];

export default function ReviewModeration() {
  const [status, setStatus] = useState("pending");
  const [rating,setRating]=useState("");
  const [offset, setOffset] = useState(0);
  const [message, setMessage] = useState("");
  const state = useResource("/reviews?" + params({status,offset,rating:rating||undefined}));

  return (
    <section className="staff-reviews-page">
      <header className="staff-reviews-intro"><div className="staff-reviews-intro-copy"><p className="staff-eyebrow">Community voices · Practice workspace</p>
      <h1>Review moderation</h1>
      <p>
        A thoughtful space for every patient’s perspective. Review submissions, protect privacy, and publish feedback with care.
      </p>
      <span className="staff-reviews-intro-note">Positive and negative feedback deserve the same fair review.</span>
      </div><div className="staff-reviews-emblem" aria-hidden="true"><WorkspaceIcon name="reviews"/><span>Listen. Review. Care.</span></div>
      </header>
      <div className="staff-reviews-toolbar"><div className="staff-reviews-tabs" role="group" aria-label="Filter reviews by status">
        {[["pending","To review"],["approved","Published"],["rejected","Rejected"],["withdrawn","Withdrawn"]].map(([value,label])=><button type="button" key={value} aria-pressed={status===value} onClick={()=>{setStatus(value);setOffset(0);setMessage("");}}>{label}</button>)}
      </div><div className="staff-reviews-filters">
        <label>Star rating<select value={rating} onChange={event=>{setRating(event.target.value);setOffset(0);setMessage("");}}><option value="">All ratings</option>{[5,4,3,2,1].map(value=><option key={value} value={value}>{value} {value===1?"star":"stars"}</option>)}</select></label>
      </div></div>
      <p className="staff-reviews-guidance">Open submissions do not verify patient identity. Check publication consent and privacy before approval; apply neutral moderation criteria.</p>
      <p className="staff-reviews-message" role="status">{message}</p>

      <Resource state={state}>{data => (
        <>
          <div className="staff-reviews-list-heading"><h2>{status==='pending'?'Awaiting your review':status==='approved'?'Published reviews':status==='rejected'?'Rejected reviews':'Withdrawn reviews'}</h2><span>{data.items.length} on this page{rating?` · ${rating}-star reviews`:""}</span></div>
          {!data.items.length && <div className="staff-reviews-empty"><WorkspaceIcon name="reviews"/><h3>{status==="pending"?"You’re all caught up":"No reviews here yet"}</h3><p>{rating?"No reviews match this rating. Choose All ratings to broaden your view.":"Reviews matching this status will appear here."}</p></div>}
          <div className="staff-reviews-grid">{data.items.map(review => (
            <ReviewItem key={`${review.id}:${review.version}`}
              review={review} zone={data.clinicTimeZone}
              reload={state.reload}
              saved={text => {
                setMessage(text);
                state.reload();
              }} />
          ))}</div>
          <div className="staff-actions staff-reviews-pagination">
            <button disabled={offset === 0}
              onClick={() => setOffset(value => Math.max(0, value - 50))}>
              Previous page
            </button>
            <span>Page {Math.floor(offset / 50) + 1}</span>
            <button disabled={data.nextOffset == null}
              onClick={() => setOffset(data.nextOffset)}>
              Next page
            </button>
          </div>
        </>
      )}</Resource>
    </section>
  );
}

export function ReviewItem({ review, zone, reload, saved }) {
  const [checks, setChecks] = useState(Object.fromEntries(
    confirmations.map(([name]) => [name, false])
  ));
  const [reason, setReason] = useState("");
  const [action, setAction] = useState("");
  const [busy, setBusy] = useState(false);
  const [error,setError]=useState(null);
  const sending=useRef(false);
  const open=value=>{setChecks(Object.fromEntries(confirmations.map(([name])=>[name,false])));setReason("");setError(null);setAction(value);};
  const checked = confirmations.every(([name]) => checks[name]);
  const pending = review.status === "pending";

  return (
    <article className={"staff-panel workspace-review-card staff-review--"+review.status}>
      <div className="workspace-review-heading"><div className="staff-review-author"><span className="staff-review-avatar" aria-hidden="true">{review.displayName.trim().split(/\s+/).slice(0,2).map(part=>part[0]).join("")}</span><div><h2>{review.displayName}</h2><time dateTime={review.createdAt}>{dateTime(review.createdAt,zone)}</time></div></div><span className={"staff-review-status staff-review-status--"+review.status}>{review.status==="pending"?"Pending review":review.status==="approved"?"Published":review.status==="rejected"?"Rejected":"Withdrawn"}</span></div>
      {review.rating == null ? <p className="staff-help">No rating submitted</p> : <div className="workspace-review-rating"><span role="img" aria-label={review.rating+" out of 5 stars"}>{Array.from({length:5},(_,index)=><span key={index} aria-hidden="true" className={index<review.rating?"is-filled":""}>★</span>)}</span><strong>{review.rating}/5</strong></div>}
      <blockquote className="staff-pre">{review.text}</blockquote>
      <p className={`staff-review-consent${review.publicationConsent?"":" staff-review-consent--missing"}`}><span aria-hidden="true">{review.publicationConsent?"✓":"!"}</span>{review.publicationConsent?"Publication consent recorded":"Publication consent not recorded"}</p>
      {review.internalReason && (
        <p className="staff-pre staff-review-note">Private moderation note: {review.internalReason}</p>
      )}
      {review.withdrawalReason&&<p className="staff-pre staff-review-note">Private withdrawal reason: {review.withdrawalReason}</p>}

      {(pending||review.status==="approved")&&<div className="staff-actions">
        {pending&&<><button className="staff-review-publish" disabled={busy||!review.publicationConsent} onClick={()=>open("approve")}>Approve and publish <span aria-hidden="true">↗</span></button><button className="staff-button--danger" disabled={busy} onClick={()=>open("reject")}>Reject</button></>}
        {review.status==="approved"&&<button className="staff-button--danger" disabled={busy} onClick={()=>open("hide")}>Hide from public site</button>}
      </div>}

      {action&&<ActionDialog className="review-moderation-dialog" title={action==="approve"?"Approve and publish this review":action==="hide"?"Hide this review":"Reject this review"} onClose={()=>setAction("")} busy={busy}>
        <div className="moderation-review-summary"><strong>{review.displayName}</strong><p>{review.rating==null?"No rating":`${review.rating} out of 5 stars`} · {dateTime(review.createdAt,zone)}</p><blockquote>{review.text}</blockquote></div>
        <form onSubmit={async event=>{
          event.preventDefault();if(sending.current||action==="approve"&&!checked||action!=="approve"&&reason.trim().length<3)return;
          sending.current=true;setBusy(true);setError(null);
          try{const result=await post(`/reviews/${review.id}/action`,{action,expectedVersion:review.version,...(action==="approve"?checks:{reason:reason.trim()})});setAction("");saved(result.message);}
          catch(failure){setError(failure);}finally{sending.current=false;setBusy(false);}
        }}><fieldset disabled={busy}>
          {action==="approve"?<><legend>Checks required before publication</legend><p>Approval publishes the submitted name, review, and rating. Complete all four checks.</p>{confirmations.map(([name,label])=><label className="staff-check" key={name}><input type="checkbox" required checked={checks[name]} onChange={event=>setChecks(current=>({...current,[name]:event.target.checked}))}/><span>{label}</span></label>)}</>:<><legend>Private moderation reason</legend><p>{action==="hide"?"This review will be removed from the public site.":"This review will not be published."} The reason stays private.</p><label>Reason for {action==="hide"?"hiding":"rejection"}<textarea required minLength={3} maxLength={500} rows={4} value={reason} onChange={event=>setReason(event.target.value)}/></label></>}
          <Problem error={error} reload={reload}/><div className="staff-actions"><button type="button" disabled={busy} onClick={()=>setAction("")}>Cancel</button><button type="submit" className={action==="approve"?"moderation-publish-button":"staff-button--danger"} disabled={busy||(action==="approve"?!checked:reason.trim().length<3)}>{busy?"Saving…":action==="approve"?"Approve and publish":action==="hide"?"Confirm hide":"Confirm rejection"}</button></div>
        </fieldset></form>
      </ActionDialog>}

    </article>
  );
}
