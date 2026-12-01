import {z} from "zod";
import {DateTime} from "luxon";
import {query,SafeError,digest,decrypt,audit} from "../db.mjs";
import {config} from "../config.mjs";
import {bookingOptions,slotsFor,databaseNow} from "../scheduling.mjs";
import {enqueueNotifications} from "../notifications.mjs";

const id=z.coerce.number().int().positive();
const day=z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const context=z.object({locationId:id,providerId:id,date:day}).strict();
const editSchema=context.extend({closed:z.boolean(),blockedStarts:z.array(z.string().datetime()).max(100),expectedHash:z.string().regex(/^[a-f0-9]{64}$/)});
const overlap=(a,b)=>Date.parse(a.startsAt)<Date.parse(b.endsAt)&&Date.parse(a.endsAt)>Date.parse(b.startsAt);
const affected=(state,closed,blocks)=>state.bookings.filter(b=>closed||blocks.some(block=>overlap(b,block)));
const fail=(code,message)=>{throw new SafeError(409,code,message);};

export function mountBookingCalendar({add,need}) {
 async function stateFor(input,ctx,c) {
  need(ctx,"availability",input.locationId,input.providerId);
  await query("SELECT id FROM providers WHERE id=? FOR UPDATE",[input.providerId],c);
  const option=(await bookingOptions(c)).find(o=>o.locationId===input.locationId&&o.providerId===input.providerId);
  if(!option)fail("OPTION_UNAVAILABLE","The booking schedule is unavailable.");
  const now=await databaseNow(c);
  const slots=await slotsFor(option,input.date,now,c,{includeUnavailable:true});
  const local=DateTime.fromISO(input.date,{zone:config.zone});
  const rows=await query("SELECT id,starts_at,ends_at,status,version,contact_enc FROM appointment_requests WHERE location_id=? AND provider_id=? AND starts_at<? AND ends_at>? AND ends_at>? AND status IN ('pending','approved') ORDER BY starts_at,id",[input.locationId,input.providerId,local.plus({days:1}).startOf('day').toUTC().toJSDate(),local.startOf('day').toUTC().toJSDate(),now.toJSDate()],c);
  const bookings=rows.map(r=>({reference:r.id,startsAt:r.starts_at.toISOString(),endsAt:r.ends_at.toISOString(),status:r.status,version:r.version,name:decrypt(r.contact_enc).name}));
  const [saved]=await query("SELECT closed FROM doctor_calendar_days WHERE location_id=? AND provider_id=? AND local_date=?",[input.locationId,input.providerId,input.date],c);
  const blocks=(await query("SELECT starts_at,ends_at FROM doctor_calendar_blocks WHERE location_id=? AND provider_id=? AND local_date=? ORDER BY starts_at",[input.locationId,input.providerId,input.date],c)).map(r=>({startsAt:r.starts_at.toISOString(),endsAt:r.ends_at.toISOString()}));
  const [revision]=await query("SELECT version FROM staff_schedule_revisions WHERE provider_id=?",[input.providerId],c);
  const data={date:input.date,closed:Boolean(saved?.closed),slots,bookings,blocks,appointmentMinutes:option.durationMinutes,clinicTimeZone:config.zone};
  return {...data,hash:digest(JSON.stringify({...data,revision:revision?.version||0,horizonDays:option.horizonDays}))};
 }
 async function prepare(body,ctx,c) {
  const state=await stateFor(body,ctx,c);
  if(state.hash!==body.expectedHash)fail("CALENDAR_CHANGED","The schedule or bookings changed. Reload this day and review again.");
  const selected=[...new Set(body.blockedStarts)];
  const blocks=selected.map(start=>state.slots.find(s=>Date.parse(s.startsAt)===Date.parse(start)));
  if(blocks.some(b=>!b))fail("SLOT_CHANGED","One of these times is no longer in the schedule. Reload this day.");
  // Keep old off-grid blocks (for example after changing visit length) until this
  // date is explicitly reopened with no blocked slots.
  const outside=body.blockedStarts.length?state.blocks.filter(b=>!state.slots.some(s=>overlap(s,b))):[];
  const allBlocks=[...blocks,...outside];
  const previous=new Set(affected(state,state.closed,state.blocks).map(b=>b.reference));
  const conflicts=affected(state,body.closed,allBlocks).filter(b=>!previous.has(b.reference));
  return {state,blocks:allBlocks,conflicts,confirmation:digest("calendar-confirm:"+JSON.stringify(body))};
 }
 add("get","/booking-calendar",async(req,ctx,c)=>stateFor(context.parse(req.query),ctx,c));
 add("get","/booking-calendar/month",async(req,ctx,c)=>{
  const input=z.object({locationId:id,providerId:id,month:z.string().regex(/^\d{4}-\d{2}$/)}).strict().parse(req.query);
  need(ctx,"availability",input.locationId,input.providerId);
  const date=DateTime.fromISO(input.month+"-01",{zone:config.zone});
  if(!date.isValid)throw new SafeError(400,"DATE_INVALID","Choose a valid month.");
  const days=await query("SELECT DATE_FORMAT(local_date,'%Y-%m-%d') AS date,closed FROM doctor_calendar_days WHERE location_id=? AND provider_id=? AND local_date BETWEEN ? AND ?",[input.locationId,input.providerId,date.toISODate(),date.endOf('month').toISODate()],c);
  const blocks=await query("SELECT DATE_FORMAT(local_date,'%Y-%m-%d') AS date,COUNT(*) AS total FROM doctor_calendar_blocks WHERE location_id=? AND provider_id=? AND local_date BETWEEN ? AND ? GROUP BY local_date",[input.locationId,input.providerId,date.toISODate(),date.endOf('month').toISODate()],c);
  const weekly=await query("SELECT weekday FROM weekly_windows WHERE location_id=? AND provider_id=?",[input.locationId,input.providerId],c);
  const exceptions=await query("SELECT DATE_FORMAT(local_date,'%Y-%m-%d') AS date,closed,open_time FROM schedule_exceptions WHERE (location_id IS NULL OR location_id=?) AND (provider_id IS NULL OR provider_id=?) AND local_date BETWEEN ? AND ?",[input.locationId,input.providerId,date.toISODate(),date.endOf('month').toISODate()],c);
  const calendarDays=Array.from({length:date.daysInMonth},(_,index)=>{
   const day=date.plus({days:index}),value=day.toISODate(),special=exceptions.filter(e=>e.date===value);
   const regularOpen=!special.some(e=>Number(e.closed))&&(special.some(e=>e.open_time)||weekly.some(w=>Number(w.weekday)===day.weekday));
   return {date:value,closed:days.some(d=>d.date===value&&Boolean(d.closed))||!regularOpen};
  });
  return {days:calendarDays,blocks};
 });
 add("post","/booking-calendar/preview",async(req,ctx,c)=>{
  const body=editSchema.strict().parse(req.body);
  const result=await prepare(body,ctx,c);
  return {conflicts:result.conflicts,confirmation:result.confirmation};
 });
 add("post","/booking-calendar/save",async(req,ctx,c)=>{
  const {confirmation,acknowledgeEmails,...body}=editSchema.extend({confirmation:z.string().regex(/^[a-f0-9]{64}$/),acknowledgeEmails:z.literal(true)}).strict().parse(req.body);
  const result=await prepare(body,ctx,c);
  if(confirmation!==result.confirmation)fail("REVIEW_REQUIRED","Review the proposed changes before saving.");
  const args=[body.locationId,body.providerId,body.date];
  await query("INSERT INTO doctor_calendar_days(location_id,provider_id,local_date,closed) VALUES(?,?,?,?) ON DUPLICATE KEY UPDATE closed=VALUES(closed)",[...args,body.closed?1:0],c);
  await query("DELETE FROM doctor_calendar_blocks WHERE location_id=? AND provider_id=? AND local_date=?",args,c);
  for(const block of result.blocks)await query("INSERT INTO doctor_calendar_blocks VALUES(?,?,?,?,?)",[...args,new Date(block.startsAt),new Date(block.endsAt)],c);
  await query("INSERT INTO staff_schedule_revisions(provider_id,version) VALUES(?,1) ON DUPLICATE KEY UPDATE version=version+1",[body.providerId],c);
  for(const booking of result.conflicts){
   const [row]=await query("SELECT contact_enc FROM appointment_requests WHERE id=?",[booking.reference],c);
   await query("UPDATE appointment_requests SET version=version+1 WHERE id=?",[booking.reference],c);
   await enqueueNotifications(c,booking.reference,"availability_changed",decrypt(row.contact_enc).email);
   await audit(c,booking.reference,ctx.subject,"appointment.reschedule_email_requested",{locationId:body.locationId,providerId:body.providerId});
  }
  await audit(c,null,ctx.subject,"doctor.calendar.saved",{locationId:body.locationId,providerId:body.providerId,date:body.date,closed:body.closed,blockedSlots:result.blocks.length,emailsQueued:result.conflicts.length});
  return {message:`Calendar saved. ${result.conflicts.length} patient reschedule email${result.conflicts.length===1?"":"s"} queued. Existing appointments remain reserved until rescheduled or cancelled.`,emailsQueued:result.conflicts.length};
 });
}
