import ActionDialog from "../components/ActionDialog.jsx";
import {useEffect,useState} from "react";
import {Link} from "react-router-dom";
import {post,params} from "./client.js";
import {useStaff,useResource,Resource,Problem,clinicDate,addDays,dateTime} from "./ui.jsx";
import {BookingSettingsPanel} from "./Dashboard.jsx";
import {calendarChanges} from "./calendar-changes.js";

const monthLabel=month=>new Intl.DateTimeFormat("en-US",{month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(month+"-01T12:00:00Z"));
const shiftMonth=(month,offset)=>{const d=new Date(month+"-01T12:00:00Z");d.setUTCMonth(d.getUTCMonth()+offset);return d.toISOString().slice(0,7);};

export default function BookingCalendar() {
 const settings=useResource("/practice");
 return <section className="booking-calendar-page"><header className="calendar-page-heading"><p className="staff-eyebrow">Your patient booking calendar</p><h1>Choose when patients can book</h1><p>Release the next few days, close a date, or uncheck a time when you are unavailable.</p></header><Resource state={settings}>{data=><CalendarBody initial={data} reloadSettings={settings.reload}/>}</Resource></section>;
}

function CalendarBody({initial,reloadSettings}) {
 const {options,pairsFor}=useStaff();
 const [settings,setSettings]=useState(initial);
 const pairs=pairsFor("availability");
 const [pairIndex,setPairIndex]=useState(0);
 const pair=pairs[pairIndex];
 const today=clinicDate(new Date(),options.clinicTimeZone);
 const last=addDays(today,settings.horizonDays);
 const [date,setDate]=useState(today),[month,setMonth]=useState(today.slice(0,7));
 const [dirty,setDirty]=useState(false),[message,setMessage]=useState("");
 const [dayOpen,setDayOpen]=useState(false),[dayBusy,setDayBusy]=useState(false);
 const monthState=useResource(pair?"/booking-calendar/month?"+params({month,locationId:pair.locationId,providerId:pair.providerId}):null);
 const dayState=useResource(pair?"/booking-calendar?"+params({locationId:pair.locationId,providerId:pair.providerId,date}):null);
 useEffect(()=>{if(date>last){setDate(last);setMonth(last.slice(0,7));}},[last,date]);
 const choose=value=>{if(dirty&&!window.confirm("Discard the unsaved changes for this day?"))return;setDirty(false);setDate(value);setMessage("");};
 return <><BookingSettingsPanel data={initial} reload={reloadSettings} onSaved={value=>{setDirty(false);setSettings(value);dayState.reload();monthState.reload();}}/>
 {pairs.length>1&&<label>Doctor schedule<select value={pairIndex} onChange={e=>{if(!dirty||window.confirm("Discard unsaved changes?")){setPairIndex(Number(e.target.value));setDirty(false);}}}>{pairs.map((p,i)=><option key={i} value={i}>{p.provider}</option>)}</select></label>}
 {!pair?<p>No booking calendar is assigned to this account.</p>:<div className="doctor-calendar-layout"><section className="staff-panel doctor-month" aria-label="Choose a date"><div className="doctor-month-heading"><button type="button" aria-label="Previous month" disabled={month<=today.slice(0,7)} onClick={()=>setMonth(shiftMonth(month,-1))}>←</button><h2>{monthLabel(month)}</h2><button type="button" aria-label="Next month" disabled={month>=last.slice(0,7)} onClick={()=>setMonth(shiftMonth(month,1))}>→</button></div><p className="staff-help">Booking is released through {last}. Select a date to change its times.</p>
 <Resource state={monthState}>{data=><><MonthGrid month={month} today={today} last={last} date={date} data={data} choose={choose}/></>}</Resource></section>
 <section className="staff-panel doctor-day"><p className="staff-eyebrow">Selected date</p><h2>{new Intl.DateTimeFormat("en-US",{weekday:"long",month:"long",day:"numeric",timeZone:"UTC"}).format(new Date(date+"T12:00:00Z"))}</h2><p role="status" className="booking-settings-success">{message}</p><Resource state={dayState}>{data=><><span className={"calendar-day-status"+(data.closed?" calendar-day-status--closed":"")}>{data.closed?"Closed for booking":"Open for booking"}</span><div className="calendar-day-metrics"><div><strong>{data.closed?0:data.slots.filter(s=>!s.blocked&&!s.occupied).length}</strong><span>Available times</span></div><div><strong>{data.bookings.length}</strong><span>Appointments</span></div><div><strong>{data.appointmentMinutes}<small> min</small></strong><span>Visit length</span></div></div><p className="staff-help">Select the times you want to offer. Existing appointments remain reserved.</p><button type="button" onClick={()=>setDayOpen(true)}>Edit available times</button></>}</Resource></section></div>}
 {dayOpen&&pair&&<ActionDialog className="calendar-editor-dialog" title="Edit this day's availability" size="wide" onClose={()=>{setDayOpen(false);setDirty(false);}} busy={dayBusy}><Resource state={dayState}>{data=><DayEditor key={date+data.hash} data={data} pair={pair} onBusy={setDayBusy} onDirty={setDirty} reload={dayState.reload} saved={text=>{setDirty(false);setMessage(text);setDayOpen(false);dayState.reload();monthState.reload();}}/>}</Resource></ActionDialog>}
 <p className="staff-help">Times use {options.clinicTimeZone}. For holidays or a change to your usual weekly hours, use the regular-hours editor below.</p></>;
}

export function MonthGrid({month,today,last,date,data,choose}) {
 const first=new Date(month+"-01T12:00:00Z"),offset=(first.getUTCDay()+6)%7;
 const count=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0)).getUTCDate();
 return <><div className="doctor-month-grid" aria-label={monthLabel(month)+" booking dates"}>{["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map(day=><span className="doctor-weekday" key={day}>{day}</span>)}{Array.from({length:offset},(_,i)=><span key={"empty"+i} aria-hidden="true"/>)}{Array.from({length:count},(_,i)=>{
  const value=month+"-"+String(i+1).padStart(2,"0"),closed=data.days.some(d=>d.date===value&&d.closed),partial=data.blocks.some(d=>d.date===value),disabled=value<today||value>last;
  const status=disabled?"Outside booking window":closed?"Closed":partial?"Limited":"Open";
  const label=new Intl.DateTimeFormat("en-US",{weekday:"long",month:"long",day:"numeric",year:"numeric",timeZone:"UTC"}).format(new Date(value+"T12:00:00Z"));
  return <button type="button" key={value} disabled={disabled} aria-pressed={value===date} aria-current={value===today?"date":undefined} aria-label={label+", "+status+(value===date?", selected":"")} className={closed?"doctor-date--closed":partial?"doctor-date--partial":"doctor-date--open"} onClick={()=>choose(value)}><strong>{i+1}</strong><small>{disabled?"—":status}</small>{value===today&&<span className="doctor-today-dot" aria-hidden="true"/>}</button>;
 })}</div><div className="doctor-calendar-legend" aria-label="Calendar key"><span><i className="doctor-key--open"/>Open</span><span><i className="doctor-key--closed"/>Closed</span><span><i className="doctor-key--partial"/>Limited times</span><span><i className="doctor-key--selected"/>Selected date</span></div><p className="staff-help">Closed days offer no appointments. Limited days have some blocked times. Gray dates are outside the booking window.</p></>;
}

export function DayEditor({data,pair,onDirty,reload,saved,onBusy}) {
 const [closed,setClosed]=useState(data.closed);
 const [blocked,setBlocked]=useState(data.slots.filter(s=>s.blocked).map(s=>s.startsAt));
 const [preview,setPreview]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(null);
 useEffect(()=>{onBusy?.(busy);return ()=>onBusy?.(false);},[busy,onBusy]);
 const edit={locationId:pair.locationId,providerId:pair.providerId,date:data.date,closed,blockedStarts:blocked,expectedHash:data.hash};
 const changes=calendarChanges(data,closed,blocked);
 const change=fn=>{fn();setPreview(null);setError(null);onDirty(true);};
 const time=value=>new Intl.DateTimeFormat("en-US",{timeZone:data.clinicTimeZone,hour:"numeric",minute:"2-digit",timeZoneName:"short"}).format(new Date(value));
 const dayLabel=new Intl.DateTimeFormat("en-US",{weekday:"long",month:"long",day:"numeric",year:"numeric",timeZone:"UTC"}).format(new Date(data.date+"T12:00:00Z"));
 async function save(checked) {
  const result=await post("/booking-calendar/save",{...edit,confirmation:checked.confirmation,acknowledgeEmails:true});
  saved(result.message);
 }
 async function submit(e) {
  e.preventDefault();if(busy||!changes.changed)return;
  setBusy(true);setError(null);
  try {
   const checked=await post("/booking-calendar/preview",edit);
   // Always use the server's current impact before deciding whether to save directly.
   if(checked.conflicts.length)setPreview(checked);
   else await save(checked);
  } catch(err){setError(err);}finally{setBusy(false);}
 }
 if(preview)return <section className="doctor-calendar-review" aria-label="Review day changes">
  <p className="staff-eyebrow">Review day changes</p><h2>{dayLabel}</h2>
  <div className="doctor-change-summary"><h3>Your selected changes</h3><ul>
   {closed!==data.closed&&<li>{closed?"Close the whole day for new bookings.":"Reopen the day using the selected available times."}</li>}
   {changes.newlyBlocked.length>0&&<li>Block these times: {changes.newlyBlocked.map(s=>time(s.startsAt)+" – "+time(s.endsAt)).join(", ")}{closed?" (also kept blocked if the day is reopened)":""}.</li>}
   {changes.released.length>0&&<li>Unblock these times: {changes.released.map(s=>time(s.startsAt)+" – "+time(s.endsAt)).join(", ")}{closed?" (the whole day remains closed)":""}.</li>}
  </ul></div>
  <h3>Patients affected ({preview.conflicts.length})</h3>
  <p>Saving sends a reschedule-request email to each patient below. Their appointments stay reserved until rescheduled or cancelled.</p>
  <ul className="doctor-affected-patients">{preview.conflicts.map(b=><li key={b.reference}><strong>{b.name}</strong><span>{dateTime(b.startsAt,data.clinicTimeZone)} · {b.status}</span></li>)}</ul>
  <Problem error={error} reload={reload}/>
  <div className="staff-actions"><button type="button" disabled={busy} onClick={()=>{setPreview(null);setError(null);}}>Back to available times</button><button type="button" disabled={busy} onClick={async()=>{if(busy)return;setBusy(true);setError(null);try{await save(preview);}catch(err){setError(err);}finally{setBusy(false);}}}>{busy?"Saving…":"Save and send reschedule emails"}</button></div>
 </section>;
 return <><h2>{dayLabel}</h2><p>Checked means you are available. Uncheck a time to block it. Already booked times stay reserved and cannot be booked again.</p>
 <form onSubmit={submit}><fieldset disabled={busy}><legend>Availability for this date</legend><label className="staff-check doctor-close-day"><input type="checkbox" checked={closed} onChange={e=>change(()=>setClosed(e.target.checked))}/><span><strong>Close this whole day</strong><small>No new bookings will be offered on this date.</small></span></label>
 <div className="calendar-slot-toolbar"><div><strong>Appointment times</strong><span>{closed?"Day closed":`${data.slots.filter(s=>!blocked.includes(s.startsAt)).length} times enabled`} · {data.clinicTimeZone}</span></div><div className="calendar-slot-tools"><button type="button" disabled={busy||(!closed&&!blocked.length)} onClick={()=>change(()=>{setClosed(false);setBlocked([]);})}>Make all times available</button><button type="button" disabled={busy||!changes.changed} onClick={()=>{setClosed(data.closed);setBlocked(data.slots.filter(s=>s.blocked).map(s=>s.startsAt));setPreview(null);setError(null);onDirty(false);}}>Reset changes</button></div></div>
 <div className="doctor-slot-grid">{data.slots.map(slot=>{const bookings=data.bookings.filter(b=>Date.parse(b.startsAt)<Date.parse(slot.endsAt)&&Date.parse(b.endsAt)>Date.parse(slot.startsAt));const available=!closed&&!blocked.includes(slot.startsAt);return <label className={"doctor-slot"+(available?" doctor-slot--open":"")+(bookings.length?" doctor-slot--booked":"")} key={slot.startsAt}><input type="checkbox" checked={available} disabled={closed} onChange={e=>change(()=>setBlocked(values=>e.target.checked?values.filter(v=>v!==slot.startsAt):[...values,slot.startsAt]))}/><span><strong>{time(slot.startsAt)} – {time(slot.endsAt)}</strong><small>{bookings.length?bookings.map(b=>b.name+" · "+b.status).join(", "):available?"Available for patients":"Not available"}</small></span></label>;})}</div>
 {!data.slots.length&&<p className="staff-empty">No bookable times fall within your working hours for this date. You can change regular hours in the editor below.</p>}
 <div className="staff-actions"><button disabled={busy||!changes.changed}>{busy?"Saving or checking changes…":changes.affected.length?"Review day changes":"Save availability"}</button></div></fieldset></form><Problem error={error} reload={reload}/></>;
}
