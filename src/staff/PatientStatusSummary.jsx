import {Resource} from "./ui.jsx";

export default function PatientStatusSummary({state}) {
 return <Resource state={state}>{data=><div className="profile-state-guide" aria-label="Patient profile counts">
  {[["approved","Approved","Normal patient access and booking."],["unapproved","Unapproved","Normal access; profiles can be approved."],["blacklisted","Blacklisted","Requests need admin review and leave the slot available."]].map(([status,title,text])=><p key={status}><strong>{title}</strong><span className={"profile-state-count profile-state-count--"+status}>{data[status]}</span><span>{text}</span></p>)}
 </div>}</Resource>;
}
