import PatientStatusSummary from "./PatientStatusSummary.jsx";
import BlacklistForm from "./BlacklistForm.jsx";
import {useState} from "react";
import {Link} from "react-router-dom";
import {PatientDirectory} from "./Dashboard.jsx";
import {useResource,Resource,Confirm,dateTime} from "./ui.jsx";
import {post} from "./client.js";

export default function PatientBlacklist() {
 const counts=useResource("/patients/profile-counts");
 const [tab,setTab]=useState("patients"),[target,setTarget]=useState(null),[message,setMessage]=useState("");
 return <section className="blacklist-page"><p className="staff-eyebrow">Administrator controls</p><h1>Patient profiles &amp; blacklist</h1><PatientStatusSummary state={counts}/><p>Listed contacts can submit a request, but no time is reserved until an administrator reviews it. The doctor receives a contact-match alert. Existing appointments stay unchanged.</p><div className="staff-actions blacklist-tabs">{[["patients","Patients"],["unapproved","Unapproved patients"],["approved","Approved patients"],["reviews","Reviews"],["list","Blacklist"],["requests","Flagged requests"]].map(([value,label])=><button key={value} aria-pressed={tab===value} onClick={()=>{setTab(value);setTarget(null);setMessage("");}}>{label}</button>)}</div><p role="status">{message}</p>
 {target&&<BlacklistForm key={JSON.stringify(target)} target={target} cancel={()=>setTarget(null)} saved={text=>{setTarget(null);setMessage(text);setTab("list");counts.reload();}}/>}
 {["patients","unapproved","approved"].includes(tab)&&<PatientDirectory key={tab} status={tab==="patients"?undefined:tab} compact onBlacklisted={counts.reload} onProfileChanged={counts.reload} onBlacklist={patient=>setTarget({patientId:patient.reference,displayName:patient.displayName||"Patient account"})}/>}
 {tab==="reviews"&&<ReviewBlacklistActions select={setTarget}/>}
 {tab==="list"&&<BlacklistEntries onChanged={counts.reload}/>}
 {tab==="requests"&&<FlaggedRequests/>}
 </section>;
}


function BlacklistEntries({onChanged}) {
 const [offset,setOffset]=useState(0),[target,setTarget]=useState(null),[message,setMessage]=useState("");
 const state=useResource("/restrictions?offset="+offset);
 return <section className="patient-directory-section"><div className="staff-section-heading"><h2>Blacklisted patients</h2></div><p role="status">{message}</p>
 <Resource state={state}>{data=><>{!data.items.length&&<p className="staff-empty">No blacklist entries.</p>}
 <div className="staff-directory">{data.items.map(item=><article className={"staff-panel patient-summary patient-summary--"+(item.active?"blacklisted":"approved")} key={item.id}>
  <header className="patient-card-heading"><h2>{item.displayName}</h2><span className={"profile-state profile-state--"+(item.active?"blacklisted":"approved")}>{item.active?"Blacklisted":"Approved"}</span></header>
  {item.email&&<p className="patient-card-contact">{item.email}</p>}{item.phone&&<p className="patient-card-contact">{item.phone}</p>}
  <div className="blacklist-card-reason"><span>Private reason</span><p>{item.reason}</p></div>
  <div className="staff-directory-actions"><button type="button" className={item.active?"":"staff-button--danger"} onClick={()=>setTarget(item)}>{item.active?"Change to approved":"Reactivate blacklist entry"}</button></div>
 </article>)}</div>
 <div className="staff-actions"><button disabled={!offset} onClick={()=>setOffset(v=>Math.max(0,v-50))}>Previous</button><span>Page {offset/50+1}</span><button disabled={data.nextOffset===null} onClick={()=>setOffset(data.nextOffset)}>Next</button></div></>}</Resource>
 {target&&<Confirm title={target.active?"Change this patient to approved?":"Reactivate this restriction?"} onCancel={()=>setTarget(null)} reload={state.reload} onConfirm={async()=>{const result=await post("/restrictions/"+target.id,{active:!target.active,expectedVersion:target.version});setMessage(result.message);setTarget(null);state.reload();onChanged?.();}}><p>{target.displayName}. {target.active?"The blacklist restriction will be removed and the linked patient profile will be approved.":"New requests will require administrator review."} Existing appointments will not be changed.</p></Confirm>}</section>;
}

function ReviewBlacklistActions({select}) {
 const [status,setStatus]=useState("pending"),[offset,setOffset]=useState(0),[draft,setDraft]=useState(""),[q,setQ]=useState(""),[rating,setRating]=useState(""),[patient,setPatient]=useState(null);
 const state=useResource("/restrictions/reviews?"+new URLSearchParams({status,offset,q,...(rating?{rating}:{})}));
 return <section><h2>Review contacts</h2><p>Search review names and text, or email addresses linked through a verified identity check. Public submissions do not establish a patient identity.</p>
 <form className="staff-grid staff-review-search" onSubmit={e=>{e.preventDefault();setQ(draft.trim());setOffset(0);if(q===draft.trim())state.reload();}}>
 <label>Search name, email, or review text<input type="search" value={draft} maxLength={254} onChange={e=>setDraft(e.target.value)}/></label>
 <label>Review status<select value={status} onChange={e=>{setStatus(e.target.value);setOffset(0);}}>{["pending","approved","rejected","withdrawn"].map(value=><option key={value} value={value}>{value}</option>)}</select></label>
 <label>Star rating<select value={rating} onChange={e=>{setRating(e.target.value);setOffset(0);}}><option value="">All ratings</option>{[5,4,3,2,1].map(value=><option key={value} value={value}>{value} {value===1?"star":"stars"}</option>)}</select></label>
 <button>Search reviews</button><button type="button" onClick={()=>{setDraft("");setQ("");setRating("");setOffset(0);state.reload();}}>Clear filters</button></form>
 <Resource state={state}>{data=><>{!data.items.length&&<p className="staff-empty">No reviews match these filters.</p>}{data.items.map(review=><article className="staff-panel workspace-review-card" key={review.id}><h3>{review.displayName}</h3>{review.patientEmail&&<p>{review.patientEmail}</p>}<p>{review.rating==null?"No rating":`${"★".repeat(review.rating)} ${review.rating}/5`} · {dateTime(review.createdAt,data.clinicTimeZone)}</p><blockquote>{review.text}</blockquote><div className="staff-actions"><button type="button" disabled={!review.patientReference} onClick={()=>setPatient(review.patientReference)}>View patient details</button><button onClick={()=>select({reviewId:review.id,displayName:review.displayName})}>Blacklist reviewer — verify identity</button></div>{!review.patientReference&&<p className="staff-help">No verified patient profile is linked to this public review.</p>}</article>)}<div className="staff-actions"><button disabled={!offset} onClick={()=>setOffset(v=>Math.max(0,v-50))}>Previous</button><span>Page {offset/50+1}</span><button disabled={data.nextOffset===null} onClick={()=>setOffset(data.nextOffset)}>Next</button></div></>}</Resource>
 {patient&&<PatientDirectory key={patient} initialPatientReference={patient} detailsOnly onDetailsClose={()=>setPatient(null)}/>}
 </section>;
}

function FlaggedRequests() {
 const [offset,setOffset]=useState(0),[decision,setDecision]=useState(null),[message,setMessage]=useState("");
 const state=useResource("/restrictions/requests?offset="+offset);
 return <section><h2>Requests needing administrator review</h2><p>These requests have no reserved slot. Allowing a request checks current availability and places it in the normal approval queue.</p><p role="status">{message}</p><Resource state={state}>{data=><>{!data.items.length&&<p className="staff-empty">No requests waiting for manual review.</p>}{data.items.map(item=><article className="staff-panel" key={item.reference}><h3>{item.patient.name}</h3><p>{item.patient.email} · {item.patient.phone}</p><p>Requested: {dateTime(item.startsAt,data.clinicTimeZone)}</p><p className="staff-pre">{item.patient.reason}</p><div className="staff-actions"><button onClick={()=>setDecision({...item,action:"allow"})}>Allow into appointment queue</button><button onClick={()=>setDecision({...item,action:"decline"})}>Decline request</button><Link to={"/staff/requests/"+item.reference}>View request details</Link></div></article>)}<div className="staff-actions"><button disabled={!offset} onClick={()=>setOffset(v=>Math.max(0,v-50))}>Previous</button><button disabled={data.nextOffset===null} onClick={()=>setOffset(data.nextOffset)}>Next</button></div></>}</Resource>{decision&&<Confirm title={decision.action==="allow"?"Allow this request into the appointment queue?":"Decline this request?"} onCancel={()=>setDecision(null)} reload={state.reload} onConfirm={async()=>{const result=await post("/restrictions/requests/"+decision.reference+"/decision",{action:decision.action,expectedVersion:decision.version});setMessage(result.message);setDecision(null);state.reload();}}><p>{decision.action==="allow"?"The requested time must still be available. Approval remains a separate step.":"A decline notification will be queued for the patient."}</p></Confirm>}</section>;
}
