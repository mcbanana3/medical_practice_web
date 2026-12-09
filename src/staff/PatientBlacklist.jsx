import PatientStatusSummary from "./PatientStatusSummary.jsx";
import {useState} from "react";
import {Link} from "react-router-dom";
import {PatientDirectory} from "./Dashboard.jsx";
import {useResource,Resource,Confirm,dateTime} from "./ui.jsx";
import {post} from "./client.js";

export default function PatientBlacklist() {
 const counts=useResource("/patients/profile-counts");
 const [tab,setTab]=useState("patients"),[message,setMessage]=useState("");
 return <section className="blacklist-page"><p className="staff-eyebrow">Administrator controls</p><h1>Patient profiles &amp; blacklist</h1><PatientStatusSummary state={counts}/><p>Listed contacts can submit a request, but no time is reserved until an administrator reviews it. The doctor receives a contact-match alert. Existing appointments stay unchanged.</p><div className="staff-actions blacklist-tabs">{[["patients","Patients"],["reviews","Reviews"],["list","Blacklist"],["requests","Flagged requests"]].map(([value,label])=><button key={value} aria-pressed={tab===value} onClick={()=>{setTab(value);setMessage("");}}>{label}</button>)}</div><p role="status">{message}</p>

 {tab==="patients"&&<PatientDirectory key="patients" compact onBlacklisted={counts.reload} onBlacklist={()=>{}}/>}
 {tab==="reviews"&&<ReviewBlacklistActions onChanged={counts.reload}/>}
 {tab==="list"&&<PatientDirectory key="blacklisted" compact status="blacklisted" onBlacklisted={counts.reload} onBlacklist={()=>{}}/>}
 {tab==="requests"&&<FlaggedRequests/>}
 </section>;
}


function ReviewBlacklistActions({onChanged}) {
 const [status,setStatus]=useState("pending"),[offset,setOffset]=useState(0),[draft,setDraft]=useState(""),[q,setQ]=useState(""),[rating,setRating]=useState(""),[patient,setPatient]=useState(null);
 const state=useResource("/restrictions/reviews?"+new URLSearchParams({status,offset,q,...(rating?{rating}:{})}));
 return <section className="blacklist-reviews-section"><h2>Review contacts</h2><p>Search review names and text, or email addresses linked through a verified identity check. Public submissions do not establish a patient identity.</p>
 <form className="staff-grid staff-review-search" onSubmit={e=>{e.preventDefault();setQ(draft.trim());setOffset(0);if(q===draft.trim())state.reload();}}>
 <label>Search name, email, or review text<input type="search" value={draft} maxLength={254} onChange={e=>setDraft(e.target.value)}/></label>
 <label>Review status<select value={status} onChange={e=>{setStatus(e.target.value);setOffset(0);}}>{["pending","approved","rejected","withdrawn"].map(value=><option key={value} value={value}>{value}</option>)}</select></label>
 <label>Star rating<select value={rating} onChange={e=>{setRating(e.target.value);setOffset(0);}}><option value="">All ratings</option>{[5,4,3,2,1].map(value=><option key={value} value={value}>{value} {value===1?"star":"stars"}</option>)}</select></label>
 <button>Search reviews</button><button type="button" onClick={()=>{setDraft("");setQ("");setRating("");setOffset(0);state.reload();}}>Clear filters</button></form>
 <Resource state={state}>{data=><>{!data.items.length&&<p className="staff-empty">No reviews match these filters.</p>}
 <div className="blacklist-reviews-grid">{data.items.map(review=><article className="blacklist-review-card" key={review.id}>
  <header className="blacklist-review-author"><span className="blacklist-review-avatar" aria-hidden="true">{review.displayName.trim().slice(0,1).toUpperCase()}</span><div><h3>{review.displayName}</h3><time dateTime={review.createdAt}>{new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:data.clinicTimeZone}).format(new Date(review.createdAt))}</time></div></header>
  {review.patientEmail&&<p className="blacklist-review-email">{review.patientEmail}</p>}
  {review.rating==null?<p className="blacklist-review-caption">No rating</p>:<span className="blacklist-review-stars" role="img" aria-label={`${review.rating} out of 5 stars`}>{[1,2,3,4,5].map(value=><span key={value} aria-hidden="true" className={value<=review.rating?"is-filled":""}>★</span>)}</span>}
  <blockquote>{review.text}</blockquote>{review.withdrawalReason&&<p className="blacklist-review-caption">Private withdrawal reason: {review.withdrawalReason}</p>}
  <div className="staff-actions">{review.patientReference&&<button type="button" onClick={()=>setPatient({reference:review.patientReference,reviewId:review.id})}>View patient details</button>}{review.canBlacklist&&<button type="button" className="staff-button--danger" onClick={()=>setPatient({reference:review.patientReference,reviewId:review.id})}>Blacklist patient</button>}</div>
  {!review.patientReference&&<p className="blacklist-review-caption">Guest review · no verified patient profile linked</p>}
 </article>)}</div>
 <div className="staff-actions"><button disabled={!offset} onClick={()=>setOffset(v=>Math.max(0,v-50))}>Previous</button><span>Page {offset/50+1}</span><button disabled={data.nextOffset===null} onClick={()=>setOffset(data.nextOffset)}>Next</button></div></>}</Resource>
 {patient&&<PatientDirectory key={patient.reference} initialPatientReference={patient.reference} blacklistReviewId={patient.reviewId} detailsOnly onBlacklist={()=>{}} onBlacklisted={()=>{state.reload();onChanged?.();}} onDetailsClose={()=>setPatient(null)}/>}
 </section>;
}

function FlaggedRequests() {
 const [offset,setOffset]=useState(0),[decision,setDecision]=useState(null),[message,setMessage]=useState("");
 const state=useResource("/restrictions/requests?offset="+offset);
 return <section><h2>Requests needing administrator review</h2><p>These requests have no reserved slot. Allowing a request checks current availability and places it in the normal approval queue.</p><p role="status">{message}</p><Resource state={state}>{data=><>{!data.items.length&&<p className="staff-empty">No requests waiting for manual review.</p>}{data.items.map(item=><article className="staff-panel" key={item.reference}><h3>{item.patient.name}</h3><p>{item.patient.email} · {item.patient.phone}</p><p>Requested: {dateTime(item.startsAt,data.clinicTimeZone)}</p><p className="staff-pre">{item.patient.reason}</p><div className="staff-actions"><button onClick={()=>setDecision({...item,action:"allow"})}>Allow into appointment queue</button><button onClick={()=>setDecision({...item,action:"decline"})}>Decline request</button><Link to={"/staff/requests/"+item.reference}>View request details</Link></div></article>)}<div className="staff-actions"><button disabled={!offset} onClick={()=>setOffset(v=>Math.max(0,v-50))}>Previous</button><button disabled={data.nextOffset===null} onClick={()=>setOffset(data.nextOffset)}>Next</button></div></>}</Resource>{decision&&<Confirm title={decision.action==="allow"?"Allow this request into the appointment queue?":"Decline this request?"} onCancel={()=>setDecision(null)} reload={state.reload} onConfirm={async()=>{const result=await post("/restrictions/requests/"+decision.reference+"/decision",{action:decision.action,expectedVersion:decision.version});setMessage(result.message);setDecision(null);state.reload();}}><p>{decision.action==="allow"?"The requested time must still be available. Approval remains a separate step.":"A decline notification will be queued for the patient."}</p></Confirm>}</section>;
}
