import BlacklistForm from "./BlacklistForm.jsx";
import PatientStatusSummary from "./PatientStatusSummary.jsx";
import ActionDialog from "../components/ActionDialog.jsx";
import { post } from "./client.js";
import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useStaff, useResource, Resource, Value, AppointmentTable, Confirm } from "./ui.jsx";
import { WorkspaceIcon, WorkspacePageHeader } from "./WorkspaceShell.jsx";

export function DashboardWelcome({session,basePath,onRefresh}) {
  return <div className="workspace-welcome"><div>
    <p className="staff-eyebrow">{basePath === "/admin" ? "Your practice at a glance" : "Your workday, organised"}</p>
    <h1>Welcome, {session.name}.</h1>
    <p className="staff-dashboard-copy">A clear view of your appointments, patients, and the little things that need your attention.</p>
    <div className="workspace-welcome-note"><WorkspaceIcon name="access"/><span>{basePath === "/admin" ? "Doctor & administrator workspace" : "Appointments & patient feedback"}</span></div>
  </div><button className="workspace-refresh" onClick={onRefresh}><WorkspaceIcon name="refresh"/>Refresh overview</button></div>;
}

export function DashboardMetrics({data,basePath}) {
  const metrics=[
    ["Pending requests",data.pending,"/appointments","appointments"],
    ["Approved today",data.today,"/appointments?status=approved&from="+data.todayDate+"&to="+data.todayDate,"calendar"],
    ["Upcoming reservations",data.upcoming,"/appointments?status=pending,approved&upcoming=1","availability"],
    ["Reviews to check",data.reviews,"/reviews","reviews"],
    ...(data.patients !== null ? [["Verified patients",data.patients,"/patients","patients"]] : [])
  ];
  return <><div className="staff-metrics">{metrics.map(([label,value,path,icon]) =>
    <Link key={label} to={basePath+path}><span className="workspace-metric-icon" aria-hidden="true"><WorkspaceIcon name={icon}/></span><div className="workspace-metric-copy"><span>{label}</span><strong>{value}</strong></div><span className="workspace-metric-arrow" aria-hidden="true"><WorkspaceIcon name="arrow"/></span></Link>
  )}</div><p className="staff-help">Appointment dates follow {data.clinicTimeZone}. Pending requests expire at their start time if they have not been approved.</p></>;
}

export function PendingRequests({data,basePath,onActionSaved}) {
  return <section className="staff-dashboard-pending"><div className="staff-section-heading"><div><p className="staff-eyebrow">Needs your attention</p><h2>Pending appointment requests</h2></div><Link to={basePath+"/appointments"}>View all pending requests →</Link></div><p className="staff-help">{data.total} pending across all dates. Showing up to 5, earliest appointment first.</p><AppointmentTable items={data.items.slice(0,5)} zone={data.clinicTimeZone} onActionSaved={onActionSaved}/></section>;
}

export function Dashboard() {
  const {basePath, can, session} = useStaff();
  const state = useResource("/dashboard");
  const pending = useResource("/requests?status=pending");
  useEffect(()=>{
    const timer=window.setInterval(()=>{if(!document.hidden){state.reload();pending.reload();}},30000);
    return ()=>window.clearInterval(timer);
  },[state.reload,pending.reload]);
  return <section className="workspace-dashboard">
    <DashboardWelcome session={session} basePath={basePath} onRefresh={()=>{state.reload();pending.reload();}}/>
    <Resource state={state}>{data=><DashboardMetrics data={data} basePath={basePath}/>}</Resource>
    <Resource state={pending}>{data=><PendingRequests data={data} basePath={basePath} onActionSaved={()=>{state.reload();pending.reload();}}/>}</Resource>
    <div className="staff-dashboard-actions"><Link to={basePath+"/appointments"}>Manage appointment requests →</Link><Link to={basePath+"/reviews"}>Review patient feedback →</Link>{can("access") && <Link to="/admin">Open administration →</Link>}</div>
  </section>;
}

export function AdminDashboard() {
 const {basePath,session}=useStaff();
 const access=useResource("/access/summary");
 const settings=useResource("/practice");
 return <section className="workspace-dashboard admin-dashboard"><div className="workspace-welcome"><div><p className="staff-eyebrow">Doctor & administrator</p><h1>Practice administration</h1><p className="staff-dashboard-copy">Welcome, {session.name}. Manage team access, practice settings, and account activity here. Appointments, patients, and reviews are in your staff workspace.</p></div><Link className="workspace-refresh" to="/staff">Open staff workspace →</Link></div>
 <Resource state={settings}>{data=><BookingSettingsPanel key={data.version} data={data} reload={settings.reload}/>}</Resource>
 <div className="admin-management-grid">{[["/blacklist","Patient blacklist","Review listed contacts and requests without reserving slots.","access"],["/access","Team & admin access","Invite staff and manage administrator accounts.","access"],["/availability","Booking calendar","Release days and uncheck unavailable appointment times.","calendar"],["/audit","Practice activity","Review account and appointment activity.","audit"]].map(([route,title,text,icon])=><Link key={route} to={basePath+route}><WorkspaceIcon name={icon}/><h2>{title}</h2><p>{text}</p><span>Open management →</span></Link>)}</div>
 <Resource state={access}>{data=><section className="staff-panel admin-capacity"><h2>Administrator accounts</h2><strong>{data.adminCount} administrator accounts</strong><p>The doctor is an administrator. You can invite additional administrators from Team access. Staff accounts retain limited access.</p><Link to={basePath+"/access"}>Manage team access →</Link></section>}</Resource></section>;
}

export function PatientDirectory({onBlacklist,compact=false,onBlacklisted,status,initialPatientReference,detailsOnly=false,onDetailsClose,blacklistReviewId}) {
  const {basePath} = useStaff();
  const initial = initialPatientReference || new URLSearchParams(useLocation().search).get("q") || "";
  const [draft,setDraft] = useState(initial);
  const [q,setQ] = useState(initial);
  const [offset,setOffset] = useState(0);
  const [selected,setSelected] = useState(initialPatientReference||"");
  const [blacklisting,setBlacklisting]=useState(false),[blacklistBusy,setBlacklistBusy]=useState(false);
  const [profileMessage,setProfileMessage]=useState("");
  const state = useResource("/directory?"+new URLSearchParams({q,offset,...(status?{status}:{})}));
  const record = useResource(selected ? "/patients/"+selected : null);
  const medical = useResource(selected ? "/patients/"+selected+"/medical" : null);
  const selectedPatient=state.data?.items.find(item=>item.reference===selected);
  const counts=useResource(!compact&&!detailsOnly?"/patients/profile-counts":null);
  return <section className="patient-directory-section">{!detailsOnly&&<>{compact?<><p className="staff-eyebrow">Patient records</p><h2>{status==="blacklisted"?"Blacklisted patients":"Find a patient"}</h2><p>Registered patient profiles, contact information, and appointment history.</p></>:<WorkspacePageHeader title="Patient directory" eyebrow="Patient records" icon="patients" description="Patient profiles, contact information, and appointment history. A clear view of the people in your care."/>}{!compact&&<PatientStatusSummary state={counts}/>}<p role="status">{profileMessage}</p>
    <form className="staff-actions" onSubmit={e=>{e.preventDefault();setQ(draft.trim());setOffset(0);setSelected("");state.reload();}}><label>Search name, email, or reference<input value={draft} onChange={e=>setDraft(e.target.value)} maxLength={254}/></label><button>Search patients</button></form>
    <Resource state={state}>{data=><><div className="staff-directory">{data.items.map(item=><article className={"staff-panel patient-summary patient-summary--"+item.profileStatus} key={item.reference}><header className="patient-card-heading"><h2>{item.displayName || "Patient account"}</h2><span className={"profile-state profile-state--"+item.profileStatus}>{item.profileStatus==="blacklisted"?"Blacklisted":item.profileStatus==="approved"?"Approved":"Unapproved"}</span></header><p className="patient-card-contact">{item.email}</p><div className="staff-directory-actions">{item.verified && !item.disabled && <button className="patient-details-button" onClick={()=>setSelected(item.reference)}>View patient details</button>}{onBlacklist&&item.profileStatus!=="blacklisted"&&<>{item.approvalStatus==="approved"&&<button className="staff-button--danger" onClick={()=>{setSelected(item.reference);setBlacklisting(false);}}>Blacklist patient</button>}</>}{onBlacklist&&item.profileStatus==="blacklisted"&&<button type="button" className="patient-details-button" onClick={()=>{setSelected(item.reference);setBlacklisting(false);}}>Change to approved</button>}</div></article>)}</div>{!data.items.length && <p className="staff-empty">No matching patient accounts.</p>}{data.truncated && <p>Directory search is limited to the latest 10,000 accounts.</p>}<div className="staff-actions"><button disabled={!offset} onClick={()=>setOffset(x=>Math.max(0,x-50))}>Previous</button><span>Page {offset/50+1}</span><button disabled={data.nextOffset===null} onClick={()=>setOffset(data.nextOffset)}>Next</button></div></>}</Resource>

    </>}
    {selected && <ActionDialog className="patient-details-dialog" title={blacklisting==="restore"?"Change to approved":blacklisting?"Blacklist patient":"Patient details"} size="wide" busy={blacklistBusy} onClose={()=>{setSelected("");setBlacklisting(false);onDetailsClose?.();}}>
      {blacklisting&&selectedPatient?<BlacklistForm inline restoring={blacklisting==="restore"} onBusy={setBlacklistBusy} target={{patientId:selectedPatient.reference,displayName:selectedPatient.displayName||"Patient account",expectedVersion:selectedPatient.profileVersion,reviewId:blacklistReviewId,restrictionId:selectedPatient.restrictionId,restrictionVersion:selectedPatient.restrictionVersion}} cancel={()=>setBlacklisting(false)} saved={message=>{setBlacklisting(false);setSelected("");setProfileMessage(message);state.reload();onBlacklisted?.();onDetailsClose?.();}}/>:<>
      <div className="patient-detail-summary">
        <div className="patient-detail-identity"><span className="patient-detail-avatar" aria-hidden="true">{(selectedPatient?.displayName||"P").trim().split(/\s+/).slice(0,2).map(part=>part[0]).join("")}</span><div><h2>{selectedPatient?.displayName||"Patient account"}</h2><p>{selectedPatient?.email}</p>{selectedPatient&&<span className={"profile-state profile-state--"+selectedPatient.profileStatus}>{selectedPatient.profileStatus==="approved"?"Approved":selectedPatient.profileStatus==="blacklisted"?"Blacklisted":"Unapproved"}</span>}</div></div>
        {onBlacklist&&selectedPatient?.profileStatus==="approved"&&!record.loading&&!record.error&&record.data&&<button type="button" className="staff-button--danger patient-detail-blacklist-button" onClick={()=>setBlacklisting(true)}>Blacklist patient</button>}
        {onBlacklist&&selectedPatient?.profileStatus==="blacklisted"&&selectedPatient.restrictionId&&!record.loading&&!record.error&&record.data&&<button type="button" className="patient-details-button patient-detail-restore-button" onClick={()=>setBlacklisting("restore")}>Change to approved</button>}
      </div>
      <div className="patient-detail-sections">
        <Resource state={record}>{data=><>
          <section className="patient-detail-section"><div className="patient-detail-section-heading"><WorkspaceIcon name="patients"/><h3>Patient information</h3></div><Value value={data.patient.profile}/></section>
          <section className="patient-detail-section"><div className="patient-detail-section-heading"><WorkspaceIcon name="appointments"/><h3>Appointment history</h3><span className="patient-detail-count">{data.appointments.length}</span></div><AppointmentTable items={data.appointments} zone={data.clinicTimeZone}/></section>
        </>}</Resource>
        <Resource state={medical}>{data=><section className="patient-detail-section"><div className="patient-detail-section-heading"><WorkspaceIcon name="info"/><h3>Patient-reported medical information</h3></div><Value value={data.details}/></section>}</Resource>
      </div>
      </>}
    </ActionDialog>}
  </section>;
}

export function BookingSettingsPanel({data,reload,onSaved}) {
 const [minutes,setMinutes]=useState(data.appointmentMinutes);
 const [days,setDays]=useState(String(data.horizonDays));
 const [version,setVersion]=useState(data.version);
 const [pendingSettings,setPendingSettings]=useState(null);
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(""),[error,setError]=useState("");
 return <section className="staff-panel booking-settings-panel" aria-labelledby="booking-settings-title"><p className="staff-eyebrow">Patient booking</p><h2 id="booking-settings-title">Set up your appointments</h2><p>Choose the length of each visit and how far ahead patients can book. Patients simply choose an available date and time.</p>
 <form onSubmit={event=>{event.preventDefault();setPendingSettings({appointmentMinutes:minutes,horizonDays:Number(days),expectedVersion:version});}}>
 <fieldset disabled={busy}><legend>Appointment booking settings</legend><div className="booking-settings-fields"><label>How long is each appointment?<select value={minutes} onChange={e=>{setMinutes(Number(e.target.value));setMessage("");}}>{[15,20,30,45,60].map(value=><option key={value} value={value}>{value} minutes</option>)}</select><span className="staff-help">This is the only appointment length offered to patients.</span></label><label>How many days ahead can patients book?<input type="number" min="1" max="365" step="1" required value={days} onChange={e=>{setDays(e.target.value);setMessage("");}}/><span className="staff-help">For example, 30 allows booking through the next 30 days.</span></label></div>
 <div className="booking-settings-summary"><strong>Your booking page will offer {minutes}-minute appointments</strong><p>Patients can choose an available time up to {days || "—"} days ahead. Pending and approved appointments block their occupied time.</p></div><p className="staff-help">Existing appointments keep their original date, time, and length. Working hours and closed days still apply.</p><div className="staff-actions"><button disabled={busy}>{busy?"Saving…":"Save booking settings"}</button><Link to="/admin/availability">Choose available days and times →</Link></div></fieldset></form>
 {pendingSettings&&<Confirm title="Save appointment booking settings?" onCancel={()=>setPendingSettings(null)} reload={reload} onConfirm={async()=>{setBusy(true);setError("");setMessage("");try{const result=await post("/practice/booking-settings",pendingSettings);setVersion(result.version);setMessage(result.message);onSaved?.(result);}finally{setBusy(false);}}}><p>New requests will use {pendingSettings.appointmentMinutes}-minute visits, available up to {pendingSettings.horizonDays} days ahead. Existing appointments keep their current times.</p></Confirm>}
 <p role="status" className="booking-settings-success">{message}</p>{message && <button type="button" onClick={reload}>Refresh saved settings</button>}{error && <div role="alert"><p>{error}</p><button type="button" onClick={reload}>Reload current settings</button></div>}</section>;
}
