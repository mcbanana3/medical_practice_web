import {before,after,test} from "node:test";
import assert from "node:assert/strict";
import {once} from "node:events";
import {randomUUID} from "node:crypto";
import {config} from "../src/config.mjs";
import {pool,query,encrypt,newId,digest,decrypt} from "../src/db.mjs";
import {createApplication} from "../src/application.mjs";
import {hashPassword} from "../src/staff/passwords.mjs";
import {S,emailHash} from "../src/staff/auth.mjs";
import {bookingOptions,slotsFor,databaseNow} from "../src/scheduling.mjs";
import {expireHolds,createRequest} from "../src/requests.mjs";
import {workspaceHome} from "../../shared/staff-permissions.js";

import {DateTime} from "luxon";

const suffix=randomUUID();
const password="Synthetic-test-password-496!";
const identities=["administrator","scheduler"].map(role=>({role,subject:"workspace-test:"+role+":"+suffix,email:role+"."+suffix+"@example.test"}));
const requestId=newId(),futureId=newId(),patientId=newId(),reviewId=newId(),pastPendingId=newId(),distantPendingId=newId(),attendanceId=newId();
let server,base;
class Client {
  cookies=new Map(); csrf="";
  async call(path,body) {
    const r=await fetch(base+"/api/staff"+path,{method:body===undefined?"GET":"POST",headers:{Origin:config.origin,Cookie:[...this.cookies].map(([k,v])=>k+"="+v).join("; "),"Content-Type":"application/json","X-Staff-CSRF":this.csrf},...(body===undefined?{}:{body:JSON.stringify(body)})});
    for(const raw of r.headers.getSetCookie()) {const pair=raw.split(";")[0]; const at=pair.indexOf("=");this.cookies.set(pair.slice(0,at),pair.slice(at+1));}
    const data=await r.json();if(data.csrfToken)this.csrf=data.csrfToken;return {status:r.status,data};
  }
  async login(identity) {
    const boot=await this.call("/auth/bootstrap");assert.equal(boot.status,200);
    assert.equal((await this.call("/auth/login",{email:identity.email,password,portal:identity.role==="administrator"?"admin":"staff",loginToken:boot.data.loginToken})).status,200);
    const session=await this.call("/auth/session");assert.equal(session.status,200);return session.data;
  }
}
before(async()=>{
  assert.equal(config.environment,"test");assert.ok(config.db.database.endsWith("_test"));assert.equal(S.enabled,true);
  await query("DELETE FROM rate_buckets");
  const hash=await hashPassword(password);
  for(const item of identities) {
    await query("INSERT INTO staff_users VALUES(?,?,?,1,1,UTC_TIMESTAMP(3))",[item.subject,S.issuer,"Synthetic "+item.role]);
    await query("INSERT INTO staff_local_credentials VALUES(?,?,?,?,?,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))",[item.subject,emailHash(item.email),encrypt({email:item.email}),hash,item.role==="administrator"?1:0]);
    await query("INSERT INTO staff_grants VALUES(?,1,1,?)",[item.subject,item.role]);
  }
  await query("INSERT INTO patient_accounts(id,email_hash,profile_enc,email_verified_at,created_at) VALUES(?,?,?,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))",[patientId,digest("synthetic:"+patientId),encrypt({displayName:"Synthetic unbooked patient",email:"synthetic-patient@example.test"})]);
  await query("INSERT INTO patient_details VALUES(?,?,1,UTC_TIMESTAMP(3))",[patientId,encrypt({phone:"+14323370555",medicalHistory:"Synthetic private medical information"})]);
  for(const [id,status,offset] of [[requestId,"completed",-2],[futureId,"pending",7],[pastPendingId,"pending",-45],[distantPendingId,"pending",60],[attendanceId,"approved",-1]]) {
    const start=new Date(Date.now()+offset*86400000),end=new Date(start.getTime()+1800000);
    await query("INSERT INTO appointment_requests(id,idempotency_key,payload_hash,location_id,provider_id,type_id,starts_at,ends_at,contact_enc,status,version,receipt_json,created_at) VALUES(?,?,?,1,1,1,?,?,?,?,1,?,UTC_TIMESTAMP(3))",[id,randomUUID(),digest(id),start,end,encrypt({name:"Synthetic guest",email:"review-recipient@example.test",phone:"+14323370555",reason:"Synthetic appointment reason"}),status,JSON.stringify({reference:id})]);
  }
  await query("INSERT INTO public_review_submissions(id,submission_key,payload_hash,location_id,provider_id,status,version,submission_enc,publication_consent,withdraw_hash,created_at,updated_at) VALUES(?,?,?,1,1,'pending',1,?,1,?,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))",[reviewId,newId()+newId(),digest(reviewId),encrypt({displayName:"Synthetic moderation test",text:"Synthetic feedback for automated permission testing.",rating:4}),newId()+newId()]);
  server=createApplication({captchaVerifier:async()=>{}}).listen(0);await once(server,"listening");base="http://127.0.0.1:"+server.address().port;
});
after(async()=>{
 try {
  if(server)await new Promise(resolve=>server.close(resolve));
  await query("DELETE FROM communications_outbox WHERE dedup_key=?",[digest("staff-message:review-request:"+requestId)]);
  await query("DELETE FROM patient_reschedules WHERE patient_id=?",[patientId]);
  await query("DELETE FROM patient_request_links WHERE patient_id=?",[patientId]);
  for(const id of [requestId,futureId,pastPendingId,distantPendingId,attendanceId]) {await query("DELETE FROM appointment_patient_notes WHERE request_id=?",[id]);await query("DELETE FROM audit_events WHERE request_id=?",[id]);await query("DELETE FROM notification_outbox WHERE request_id=?",[id]);await query("DELETE FROM appointment_requests WHERE id=?",[id]);}
  await query("DELETE FROM patient_details WHERE patient_id=?",[patientId]);await query("DELETE FROM patient_accounts WHERE id=?",[patientId]);
  await query("DELETE FROM public_review_submissions WHERE id=?",[reviewId]);
  for(const item of identities) {
    await query("DELETE FROM audit_events WHERE actor=?",[item.subject]);
    await query("DELETE FROM staff_previews WHERE subject=?",[item.subject]);
    await query("DELETE FROM staff_sessions WHERE subject=?",[item.subject]);await query("DELETE FROM staff_grants WHERE subject=?",[item.subject]);
    await query("DELETE FROM staff_local_credentials WHERE subject=?",[item.subject]);await query("DELETE FROM staff_users WHERE subject=?",[item.subject]);
  }
 }finally{await pool.end();}
});
test("shared login returns saved roles; anonymous and staff access cannot reach admin data",async()=>{
  const anonymous=new Client();assert.equal((await anonymous.call("/directory")).status,401);
  const staff=new Client();const session=await staff.login(identities[1]);assert.equal(workspaceHome(session),"/staff");
  for(const path of ["/directory","/practice","/access","/patients/"+patientId,"/patients/"+patientId+"/medical","/audit","/availability?locationId=1&providerId=1&from=2026-11-26&to=2026-11-27"]) assert.equal((await staff.call(path)).status,403,path);
  assert.equal((await staff.call("/dashboard")).status,200);
  assert.equal((await staff.call("/reviews")).status,200);
  assert.equal((await staff.call("/requests/"+futureId+"/action",{action:"approve",expectedVersion:1})).status,200);
  assert.equal((await staff.call("/requests/"+requestId+"/action",{action:"no_show",expectedVersion:1})).status,409);
  assert.equal((await staff.call("/access/invite",{email:"blocked@example.test",displayName:"Blocked",locationId:1,providerId:1,roles:["administrator"],impactConfirmed:true})).status,403);
});
test("administrator sees unbooked patient profiles and medical data",async()=>{
  const admin=new Client();const session=await admin.login(identities[0]);assert.equal(workspaceHome(session),"/admin");
  const summary=await admin.call("/access/summary");assert.equal(summary.status,200);assert.ok(summary.data.adminCount>=1);assert.equal(summary.data.items,undefined);
  const staffSummary=new Client();await staffSummary.login(identities[1]);assert.equal((await staffSummary.call("/access/summary")).status,403);
  const all=await admin.call("/directory");assert.equal(all.status,200);assert.ok(all.data.items.some(item=>item.reference===patientId));
  const name=await admin.call("/directory?q=Synthetic%20unbooked");assert.equal(name.status,200);assert.ok(name.data.items.some(item=>item.reference===patientId));
  const directory=await admin.call("/directory?q="+patientId);assert.equal(directory.status,200);assert.equal(directory.data.items[0].reference,patientId);
  const profile=await admin.call("/patients/"+patientId);assert.equal(profile.status,200);assert.equal(profile.data.patient.profile.phone,"+14323370555");
  const medical=await admin.call("/patients/"+patientId+"/medical");assert.equal(medical.status,200);assert.equal(medical.data.details.medicalHistory,"Synthetic private medical information");
  assert.equal((await admin.call("/practice")).status,200);
});
test("review requests are post-visit, persistent and deduplicated",async()=>{
  const staff=new Client();await staff.login(identities[1]);
  assert.equal((await staff.call("/requests/"+futureId+"/review-request",{})).status,400);
  assert.equal((await staff.call("/requests/"+requestId+"/review-request",{})).status,200);
  assert.equal((await staff.call("/requests/"+requestId+"/review-request",{})).status,200);
  const rows=await query("SELECT payload_enc FROM communications_outbox WHERE dedup_key=?",[digest("staff-message:review-request:"+requestId)]);
  assert.equal(rows.length,1);const message=decrypt(rows[0].payload_enc);
  assert.equal(message.to,"review-recipient@example.test");assert.ok(message.text.includes("/reviews#share-review"));assert.ok(!message.text.includes("Synthetic appointment reason"));
  const detail=await staff.call("/requests/"+requestId);assert.equal(detail.data.reviewInvitation.status,"pending");assert.deepEqual(detail.data.notifications,[]);
});

test("staff can approve, hide and reject feedback without access-management privileges",async()=>{
  const staff=new Client();await staff.login(identities[1]);
  const checks={authenticityConfirmed:true,permissionConfirmed:true,privacyChecked:true,neutralModerationConfirmed:true};
  assert.equal((await staff.call("/reviews/"+reviewId+"/action",{action:"approve",expectedVersion:1,...checks})).status,200);
  assert.equal((await staff.call("/reviews/"+reviewId+"/action",{action:"hide",expectedVersion:2,reason:"Synthetic moderation check"})).status,200);
  assert.equal((await staff.call("/reviews/"+reviewId+"/action",{action:"reject",expectedVersion:3,reason:"Synthetic moderation check"})).status,200);
  assert.equal((await staff.call("/access")).status,403);
});

test("dashboard pending totals and the unfiltered queue agree across past and distant dates",async()=>{
 const versionClient=new Client();await versionClient.login(identities[0]);const versioned=await versionClient.call("/requests?status=pending");assert.equal(versioned.status,200);assert.ok(versioned.data.items.length);assert.ok(versioned.data.items.every(item=>Number.isInteger(item.version)&&item.version>0));
  for(const identity of identities) {
    const client=new Client();await client.login(identity);
    const dashboard=await client.call("/dashboard");
    const all=await client.call("/requests?status=pending");
    assert.equal(all.status,200);assert.equal(all.data.total,dashboard.data.pending);
    for(const id of [pastPendingId,distantPendingId]) {
      const row=all.data.items.find(item=>item.reference===id);assert.ok(row,"all-dates pending queue includes "+id);
      assert.equal(row.patient.name,"Synthetic guest");assert.equal(row.patient.email,"review-recipient@example.test");
      assert.equal(row.patient.phone,"+14323370555");assert.equal(row.patient.reason,"Synthetic appointment reason");
      assert.equal(Object.hasOwn(row,"contact_enc"),false);
    }
    const guest=await client.call("/requests?q=review-recipient%40example.test");assert.equal(guest.status,200);assert.ok(guest.data.items.some(item=>item.reference===futureId));
    assert.ok(!JSON.stringify(guest.data).includes("contact_enc"));
    assert.equal((await client.call("/requests?q=review-recipient%40example.test&providerId=999999")).data.total,0);
    const upcoming=await client.call("/requests?status=pending,approved&upcoming=1");assert.equal(upcoming.status,200);assert.equal(upcoming.data.total,dashboard.data.upcoming);
    const approvedToday=await client.call("/requests?status=approved&from="+dashboard.data.todayDate+"&to="+dashboard.data.todayDate);assert.equal(approvedToday.status,200);assert.equal(approvedToday.data.total,dashboard.data.today);
    const today=DateTime.now().setZone(config.zone);
    const range=await client.call("/requests?status=pending&from="+today.toISODate()+"&to="+today.plus({days:29}).toISODate());
    assert.equal(range.status,200);assert.ok(!range.data.items.some(item=>[pastPendingId,distantPendingId].includes(item.reference)));
    const exact=await client.call("/requests?status=pending&q="+pastPendingId);assert.equal(exact.data.total,1);
    assert.equal((await client.call("/requests?from="+today.toISODate())).status,400);
  }
});

test("staff publish patient-visible notes and record completion or nonattendance",async()=>{
  const staff=new Client();await staff.login(identities[1]);
  const before=(await staff.call("/requests/"+futureId)).data;
  assert.equal(before.canComplete,false);
  assert.equal((await staff.call("/requests/"+futureId+"/action",{action:"completed",expectedVersion:before.version})).status,409);
  const text="Synthetic patient instructions.\nPlease contact the care team for follow-up.";
  assert.equal((await staff.call("/requests/"+futureId+"/patient-notes",{text,expectedVersion:before.version})).status,200);
  assert.equal((await staff.call("/requests/"+futureId+"/patient-notes",{text,expectedVersion:before.version})).status,409);
  const notes=(await staff.call("/requests/"+futureId)).data;
  assert.equal(notes.patientNotes[0].text,text);
  const [stored]=await query("SELECT note_enc FROM appointment_patient_notes WHERE request_id=?",[futureId]);assert.ok(!stored.note_enc.includes("Synthetic patient instructions"));
  const [mail]=await query("SELECT payload_enc FROM notification_outbox WHERE request_id=? AND event_type LIKE 'note_added:%' LIMIT 1",[futureId]);assert.ok(!JSON.stringify(decrypt(mail.payload_enc)).includes(text));
  await query("UPDATE appointment_requests SET starts_at=DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 60 MINUTE),ends_at=DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 30 MINUTE) WHERE id=?",[futureId]);
  const ready=(await staff.call("/requests/"+futureId)).data;assert.equal(ready.canComplete,true);
  assert.equal((await staff.call("/requests/"+futureId+"/action",{action:"completed",expectedVersion:ready.version})).status,200);
  const attendance=(await staff.call("/requests/"+attendanceId)).data;
  assert.equal((await staff.call("/requests/"+attendanceId+"/action",{action:"no_show",expectedVersion:attendance.version})).status,200);
});
test("past pending requests expire once; future pending and approved outcomes are preserved",async()=>{
  await Promise.all([expireHolds(),expireHolds()]);await expireHolds();
  const [past]=await query("SELECT status FROM appointment_requests WHERE id=?",[pastPendingId]);assert.equal(past.status,"expired");
  const [future]=await query("SELECT status FROM appointment_requests WHERE id=?",[distantPendingId]);assert.equal(future.status,"pending");
  const [done]=await query("SELECT status FROM appointment_requests WHERE id=?",[futureId]);assert.equal(done.status,"completed");
  const events=await query("SELECT id FROM notification_outbox WHERE request_id=? AND event_type LIKE 'expired:%'",[pastPendingId]);assert.equal(events.length,2);
  const audits=await query("SELECT id FROM audit_events WHERE request_id=? AND event='request.expired'",[pastPendingId]);assert.equal(audits.length,1);
});

test("replacement expiry preserves its approved original, cancellation remains independent, and original expiry closes the replacement",async()=>{
  for(const id of [attendanceId,distantPendingId]) await query("INSERT INTO patient_request_links VALUES(?,?,UTC_TIMESTAMP(3))",[id,patientId]);
  await query("UPDATE appointment_requests SET status='approved',version=version+1,starts_at=DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 3 DAY),ends_at=DATE_ADD(DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 3 DAY),INTERVAL 30 MINUTE) WHERE id=?",[attendanceId]);
  await query("UPDATE appointment_requests SET starts_at=DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 1 MINUTE),ends_at=DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 29 MINUTE) WHERE id=?",[distantPendingId]);
  await query("INSERT INTO patient_reschedules(replacement_id,original_id,patient_id,state,created_at) VALUES(?,?,?,'pending',UTC_TIMESTAMP(3))",[distantPendingId,attendanceId,patientId]);
  await expireHolds();
  let [original]=await query("SELECT * FROM appointment_requests WHERE id=?",[attendanceId]);assert.equal(original.status,"approved");
  let [relation]=await query("SELECT state FROM patient_reschedules WHERE replacement_id=?",[distantPendingId]);assert.equal(relation.state,"expired");
  await query("UPDATE appointment_requests SET status='pending',version=version+1,starts_at=DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 7 DAY),ends_at=DATE_ADD(DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 7 DAY),INTERVAL 30 MINUTE) WHERE id=?",[distantPendingId]);
  await query("UPDATE patient_reschedules SET state='pending' WHERE replacement_id=?",[distantPendingId]);
  const staff=new Client();await staff.login(identities[1]);
  const replacement=(await staff.call("/requests/"+distantPendingId)).data;
  assert.equal((await staff.call("/requests/"+distantPendingId+"/action",{action:"cancel",expectedVersion:replacement.version})).status,200);
  [original]=await query("SELECT status FROM appointment_requests WHERE id=?",[attendanceId]);assert.equal(original.status,"approved");
  await query("UPDATE appointment_requests SET status='pending',version=version+1,starts_at=DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 1 MINUTE),ends_at=DATE_ADD(UTC_TIMESTAMP(3),INTERVAL 29 MINUTE) WHERE id=?",[attendanceId]);
  await query("UPDATE appointment_requests SET status='pending',version=version+1 WHERE id=?",[distantPendingId]);
  await query("UPDATE patient_reschedules SET state='pending' WHERE replacement_id=?",[distantPendingId]);
  await expireHolds();
  for(const id of [attendanceId,distantPendingId]) {const [row]=await query("SELECT status FROM appointment_requests WHERE id=?",[id]);assert.equal(row.status,"expired");}
  [relation]=await query("SELECT state FROM patient_reschedules WHERE replacement_id=?",[distantPendingId]);assert.equal(relation.state,"expired");
});


test("admins can use both portals, staff cannot use admin login, and additional admins can be invited",async()=>{
 await query("DELETE FROM rate_buckets");
 for(const identity of identities){
  const client=new Client(),boot=await client.call("/auth/bootstrap");
  const wrong=await client.call("/auth/login",{email:identity.email,password,portal:identity.role==="administrator"?"staff":"admin",loginToken:boot.data.loginToken});
  assert.equal(wrong.status,identity.role==="administrator"?200:401);
  if(identity.role==="administrator") {
   const session=await client.call("/auth/session");
   assert.ok(session.data.grants.some(g=>g.role==="administrator"));
   assert.equal((await client.call("/dashboard")).status,200);
   assert.equal((await client.call("/directory")).status,200);
  }
 }
 const admin=new Client();await admin.login(identities[0]);
 const doctorDemotion=await admin.call("/access",{subject:identities[0].subject,displayName:"Synthetic doctor",locationId:1,providerId:1,roles:["scheduler"],impactConfirmed:true});
 assert.equal(doctorDemotion.status,403);assert.equal(doctorDemotion.data.error.code,"DOCTOR_ADMIN_REQUIRED");
 await query("INSERT INTO staff_grants VALUES(?,1,1,'administrator')",[identities[1].subject]);
 const capacity=await admin.call("/access");assert.equal(capacity.data.adminCount,2);assert.equal(capacity.data.adminLimit,undefined);
 const email="third-admin."+suffix+"@example.test";
 try {
  const third=await admin.call("/access/invite",{email,displayName:"Third administrator",locationId:1,providerId:1,roles:["administrator"],impactConfirmed:true});
  assert.equal(third.status,200);
  assert.equal((await admin.call("/access")).data.adminCount,3);
 } finally {
  const [invited]=await query("SELECT subject FROM staff_local_credentials WHERE email_hash=?",[emailHash(email)]);
  if(invited){
   const tokens=await query("SELECT id FROM staff_local_tokens WHERE subject=?",[invited.subject]);
   for(const token of tokens)await query("DELETE FROM communications_outbox WHERE dedup_key=?",[digest("staff-message:staff-token:"+token.id)]);
   await query("DELETE FROM audit_events WHERE actor=? OR details LIKE ?",[invited.subject,"%"+invited.subject+"%"]);
   for(const table of ["staff_local_tokens","staff_local_recovery","staff_sessions","staff_scopes","staff_grants","staff_local_credentials","staff_users"])await query("DELETE FROM "+table+" WHERE subject=?",[invited.subject]);
  }
 }
});


test("doctor booking settings control public slots and horizon while preserving existing visits",async()=>{
 const [original]=await query("SELECT * FROM practice_booking_settings WHERE id=1");
 const [existing]=await query("SELECT starts_at,ends_at FROM appointment_requests WHERE id=?",[futureId]);
 const admin=new Client();await admin.login(identities[0]);
 const staff=new Client();await staff.login(identities[1]);
 const initial=(await admin.call("/practice")).data;
 const body={appointmentMinutes:45,horizonDays:7,expectedVersion:initial.version};
 // The synthetic scheduler was promoted by the preceding capacity test. Remove only that grant.
 await query("DELETE FROM staff_grants WHERE subject=? AND role='administrator'",[identities[1].subject]);
 assert.equal((await staff.call("/practice/booking-settings",body)).status,403);
 let created;
 try {
  assert.equal((await admin.call("/practice/booking-settings",{...body,appointmentMinutes:0})).status,400);
  assert.equal((await admin.call("/practice/booking-settings",{...body,horizonDays:366})).status,400);
  const saved=await admin.call("/practice/booking-settings",body);assert.equal(saved.status,200);assert.equal(saved.data.appointmentMinutes,45);
  assert.equal((await admin.call("/practice/booking-settings",body)).status,409);
  const metadata=await (await fetch(base+"/api/booking/options")).json();assert.ok(metadata.options.every(o=>o.durationMinutes===45));
  const now=await databaseNow(),option=(await bookingOptions())[0];
  assert.equal(metadata.maxDate,now.setZone(config.zone).plus({days:7}).toISODate());
  await assert.rejects(()=>slotsFor(option,now.setZone(config.zone).plus({days:8}).toISODate(),now),e=>e.code==="DATE_OUT_OF_RANGE");
  let selected;
  for(let day=1;day<=7&&!selected;day++)selected=(await slotsFor(option,now.setZone(config.zone).plus({days:day}).toISODate(),now))[0];
  assert.ok(selected,"A test working window must offer a slot");
  assert.equal(Date.parse(selected.endsAt)-Date.parse(selected.startsAt),45*60000);
  const input={locationId:option.locationId,providerId:option.providerId,typeId:option.typeId,startsAt:selected.startsAt,name:"Synthetic settings patient",email:"settings-test@example.test",phone:"+14323370555",reason:"Annual checkup"};
  created=(await createRequest(input,randomUUID())).receipt.reference;
  const [booked]=await query("SELECT starts_at,ends_at FROM appointment_requests WHERE id=?",[created]);assert.equal(booked.ends_at-booked.starts_at,45*60000);
  await assert.rejects(()=>createRequest(input,randomUUID()),e=>e.code==="SLOT_UNAVAILABLE");
  const remaining=await slotsFor(option,DateTime.fromISO(selected.startsAt).setZone(config.zone).toISODate(),now);
  assert.ok(remaining.every(slot=>Date.parse(slot.endsAt)<=Date.parse(selected.startsAt)||Date.parse(slot.startsAt)>=Date.parse(selected.endsAt)));
  const [unchanged]=await query("SELECT starts_at,ends_at FROM appointment_requests WHERE id=?",[futureId]);assert.deepEqual(unchanged,existing);
 }finally{
  if(created){await query("DELETE FROM notification_outbox WHERE request_id=?",[created]);await query("DELETE FROM audit_events WHERE request_id=?",[created]);await query("DELETE FROM appointment_requests WHERE id=?",[created]);}
  await query("UPDATE practice_booking_settings SET appointment_minutes=?,horizon_days=?,version=?,updated_at=? WHERE id=1",[original.appointment_minutes,original.horizon_days,original.version,original.updated_at]);
 }
});


test("doctor calendar blocks days and individual slots, emails affected guests and patients once, and preserves reservations",async()=>{
 await query("DELETE FROM rate_buckets");
 const admin=new Client();await admin.login(identities[0]);
 const staff=new Client();await staff.login(identities[1]);
 const now=await databaseNow(),option=(await bookingOptions())[0];
 let date,slots;
 for(let offset=2;offset<=6;offset++){
  date=now.setZone(config.zone).plus({days:offset}).toISODate();slots=await slotsFor(option,date,now);
  const localDay=DateTime.fromISO(date,{zone:config.zone});
  const [otherBookings]=await query("SELECT COUNT(*) AS total FROM appointment_requests WHERE provider_id=? AND status IN ('pending','approved') AND starts_at<? AND ends_at>?",[option.providerId,localDay.plus({days:1}).startOf('day').toUTC().toJSDate(),localDay.startOf('day').toUTC().toJSDate()]);
  if(slots.length>=3&&!Number(otherBookings.total))break;
  slots=[];
 }
 assert.ok(slots.length>=3,"Calendar email test requires a working day without unrelated reservations");
 const scope={locationId:option.locationId,providerId:option.providerId,date};
 const url="/booking-calendar?"+new URLSearchParams(scope);
 assert.equal((await staff.call(url)).status,403);
 const created=[];
 try {
  for(let i=0;i<2;i++){
   const input={...scope,typeId:option.typeId,startsAt:slots[i].startsAt,name:i?"Synthetic returning patient":"Synthetic guest patient",email:i?"calendar-returning@example.test":"calendar-guest@example.test",phone:"+14323370555",reason:"Synthetic calendar test"};delete input.date;
   const id=(await createRequest(input,randomUUID())).receipt.reference;created.push(id);
   if(i===0)await query("UPDATE appointment_requests SET status='approved',version=version+1 WHERE id=?",[id]);
   else await query("INSERT INTO patient_request_links VALUES(?,?,UTC_TIMESTAMP(3))",[id,patientId]);
  }
  const data=(await admin.call(url)).data;
  assert.ok(data.slots.some(s=>s.occupied));
  const edit={...scope,closed:false,blockedStarts:[slots[0].startsAt,slots[2].startsAt],expectedHash:data.hash};
  assert.equal((await staff.call("/booking-calendar/preview",edit)).status,403);
  assert.equal((await admin.call("/booking-calendar/preview",{...edit,blockedStarts:[now.toISO()]})).status,409);
  const preview=await admin.call("/booking-calendar/preview",edit);assert.equal(preview.status,200);assert.equal(preview.data.conflicts.length,1);assert.equal(preview.data.conflicts[0].reference,created[0]);
  assert.equal((await admin.call("/booking-calendar/save",{...edit,confirmation:preview.data.confirmation,acknowledgeEmails:false})).status,400);
  let saved=await admin.call("/booking-calendar/save",{...edit,confirmation:preview.data.confirmation,acknowledgeEmails:true});assert.equal(saved.status,200);assert.equal(saved.data.emailsQueued,1);
  assert.equal((await admin.call("/booking-calendar/save",{...edit,confirmation:preview.data.confirmation,acknowledgeEmails:true})).status,409);
  let publicSlots=await slotsFor(option,date,await databaseNow());assert.ok(!publicSlots.some(s=>s.startsAt===slots[2].startsAt));
  await assert.rejects(()=>createRequest({locationId:scope.locationId,providerId:scope.providerId,typeId:option.typeId,startsAt:slots[2].startsAt,name:"Blocked request",email:"blocked-calendar@example.test",phone:"+14323370555",reason:"Checkup"},randomUUID()),e=>e.code==="SLOT_UNAVAILABLE");
  const unchanged=(await admin.call(url)).data;
  const repeat={...edit,expectedHash:unchanged.hash};const repeatPreview=(await admin.call("/booking-calendar/preview",repeat)).data;assert.equal(repeatPreview.conflicts.length,0);
  assert.equal((await admin.call("/booking-calendar/save",{...repeat,confirmation:repeatPreview.confirmation,acknowledgeEmails:true})).data.emailsQueued,0);
  const current=(await admin.call(url)).data;
  const close={...edit,closed:true,expectedHash:current.hash};const closePreview=(await admin.call("/booking-calendar/preview",close)).data;assert.equal(closePreview.conflicts.length,1);assert.equal(closePreview.conflicts[0].reference,created[1]);
  assert.equal((await admin.call("/booking-calendar/save",{...close,confirmation:closePreview.confirmation,acknowledgeEmails:true})).data.emailsQueued,1);
  assert.deepEqual(await slotsFor(option,date,await databaseNow()),[]);
  const month=await admin.call("/booking-calendar/month?"+new URLSearchParams({locationId:scope.locationId,providerId:scope.providerId,month:date.slice(0,7)}));assert.ok(month.data.days.some(d=>d.date===date&&d.closed));
  for(const [i,id] of created.entries()){
   const [booking]=await query("SELECT status FROM appointment_requests WHERE id=?",[id]);assert.equal(booking.status,i?"pending":"approved");
   const mails=await query("SELECT payload_enc FROM notification_outbox WHERE request_id=? AND event_type LIKE 'availability_changed:%' AND recipient_type='patient'",[id]);assert.equal(mails.length,1);const payload=decrypt(mails[0].payload_enc);assert.equal(payload.event,"availability_changed");assert.equal(payload.reference,id);assert.ok(payload.to.startsWith("calendar-"));
  }
  const closed=(await admin.call(url)).data;
  const reopen={...edit,closed:false,blockedStarts:[],expectedHash:closed.hash};const reopenPreview=(await admin.call("/booking-calendar/preview",reopen)).data;
  assert.equal((await admin.call("/booking-calendar/save",{...reopen,confirmation:reopenPreview.confirmation,acknowledgeEmails:true})).data.emailsQueued,0);
  assert.ok((await slotsFor(option,date,await databaseNow())).some(s=>s.startsAt===slots[2].startsAt));
  const normal=(await admin.call("/availability?"+new URLSearchParams({locationId:scope.locationId,providerId:scope.providerId,from:date,to:date}))).data;
  const hoursPreview=await admin.call("/availability/preview",{locationId:scope.locationId,providerId:scope.providerId,from:date,to:date,weekly:normal.weekly,exceptions:[{date,closed:true}]});
  assert.equal(hoursPreview.status,200);assert.equal(hoursPreview.data.conflicts.length,2);
  assert.equal((await admin.call("/availability/save",{previewId:hoursPreview.data.previewId,acknowledgeConflicts:true})).status,200);
  for(const id of created){const [count]=await query("SELECT COUNT(*) AS total FROM notification_outbox WHERE request_id=? AND event_type LIKE 'availability_changed:%' AND recipient_type='patient'",[id]);assert.equal(Number(count.total),2);}
 }finally{
  await query("DELETE FROM schedule_exceptions WHERE location_id=? AND provider_id=? AND local_date=?",[scope.locationId,scope.providerId,date]);
  await query("DELETE FROM doctor_calendar_blocks WHERE location_id=? AND provider_id=? AND local_date=?",[scope.locationId,scope.providerId,date]);
  await query("DELETE FROM doctor_calendar_days WHERE location_id=? AND provider_id=? AND local_date=?",[scope.locationId,scope.providerId,date]);
  for(const id of created){await query("DELETE FROM patient_request_links WHERE request_id=?",[id]);await query("DELETE FROM notification_outbox WHERE request_id=?",[id]);await query("DELETE FROM audit_events WHERE request_id=?",[id]);await query("DELETE FROM appointment_requests WHERE id=?",[id]);}
 }
});


test("only admins manage the blacklist; listed guest and returning requests send alerts without reserving slots",async()=>{
 await query("DELETE FROM rate_buckets");
 const admin=new Client();await admin.login(identities[0]);
 const staff=new Client();await staff.login(identities[1]);
 assert.equal((await staff.call("/restrictions")).status,403);
 assert.equal((await staff.call("/restrictions/requests")).status,403);
 const body={patientId,displayName:"Synthetic restricted patient",reason:"Synthetic identity confirmed for testing",identityConfirmed:true};
 assert.equal((await staff.call("/restrictions",body)).status,403);
 assert.equal((await admin.call("/restrictions",{...body,identityConfirmed:false})).status,400);
 let entry;const created=[];
 try {
  const rejected=await admin.call("/restrictions",body);assert.equal(rejected.status,409);assert.equal(rejected.data.error.code,"PROFILE_APPROVAL_REQUIRED");
  const emailRejected=await admin.call("/restrictions",{displayName:body.displayName,reason:body.reason,email:"synthetic-patient@example.test",identityConfirmed:true});assert.equal(emailRejected.status,409);assert.equal(emailRejected.data.error.code,"PROFILE_APPROVAL_REQUIRED");
  const profile=(await admin.call("/directory?q="+patientId)).data.items[0];
  await query("UPDATE patient_accounts SET approval_status='approved',approval_version=approval_version+1 WHERE id=?",[patientId]);
  const added=await admin.call("/restrictions",body);assert.equal(added.status,200);entry=added.data.id;
  await query("UPDATE patient_restrictions SET review_id=? WHERE id=?",[reviewId,entry]);
  assert.equal((await admin.call("/restrictions",body)).status,409);
  const listed=(await admin.call("/restrictions")).data.items.find(row=>row.id===entry);assert.ok(listed.active);assert.equal(listed.patientId,patientId);assert.equal(listed.reviewId,reviewId);
  const [reviewState]=await query("SELECT status FROM public_review_submissions WHERE id=?",[reviewId]);
  const reviewPath="/restrictions/reviews?status="+reviewState.status;
  const searched=await admin.call(reviewPath+"&q=synthetic-patient%40example.test&rating=4");assert.equal(searched.status,200);
  assert.equal(searched.data.items.find(item=>item.id===reviewId).patientReference,patientId);
  assert.equal((await admin.call(reviewPath+"&q=automated%20permission&rating=4")).data.items.some(item=>item.id===reviewId),true);
  assert.equal((await admin.call(reviewPath+"&q=Synthetic%20moderation&rating=1")).data.items.some(item=>item.id===reviewId),false);
  assert.equal((await admin.call(reviewPath+"&rating=6")).status,400);
  assert.equal((await staff.call(reviewPath)).status,403);
  const now=await databaseNow(),option=(await bookingOptions())[0];let date,available;
  for(let offset=2;offset<=6;offset++){date=now.setZone(config.zone).plus({days:offset}).toISODate();available=await slotsFor(option,date,now);if(available.length>=3)break;}
  assert.ok(available.length>=3);
  const baseInput={locationId:option.locationId,providerId:option.providerId,typeId:option.typeId,startsAt:available[0].startsAt,name:"Synthetic listed guest",email:"synthetic-patient@example.test",phone:"+12025550123",reason:"Synthetic request"};
  const key=randomUUID();const first=await createRequest(baseInput,key);created.push(first.receipt.reference);assert.equal(first.receipt.submissionStatus,"manual_review");
  assert.ok((await slotsFor(option,date,await databaseNow())).some(slot=>slot.startsAt===available[0].startsAt));
  assert.ok((await createRequest(baseInput,key)).replayed);
  const mails=await query("SELECT payload_enc,recipient_type FROM notification_outbox WHERE request_id=?",[created[0]]);assert.equal(mails.length,2);assert.ok(mails.every(mail=>decrypt(mail.payload_enc).event==="manual_review_requested"));
  const staffAction=await staff.call("/requests/"+created[0]+"/action",{action:"approve",expectedVersion:1});assert.equal(staffAction.status,409);
  const normal=await createRequest({...baseInput,name:"Different synthetic patient",email:"not-listed@example.test"},randomUUID());created.push(normal.receipt.reference);assert.equal(normal.receipt.submissionStatus,"pending");
  assert.equal((await admin.call("/restrictions/requests/"+created[0]+"/decision",{action:"allow",expectedVersion:1})).status,409);
  const returning=await createRequest({...baseInput,email:"changed-account-email@example.test",startsAt:available[1].startsAt},randomUUID(),{patientId});created.push(returning.receipt.reference);assert.equal(returning.receipt.submissionStatus,"manual_review");
  assert.ok((await slotsFor(option,date,await databaseNow())).some(slot=>slot.startsAt===available[1].startsAt));
  assert.equal((await staff.call("/restrictions/requests/"+created[2]+"/decision",{action:"allow",expectedVersion:1})).status,403);
  assert.equal((await admin.call("/restrictions/requests/"+created[2]+"/decision",{action:"allow",expectedVersion:1})).status,200);
  assert.ok(!(await slotsFor(option,date,await databaseNow())).some(slot=>slot.startsAt===available[1].startsAt));
  assert.equal((await admin.call("/restrictions/requests/"+created[0]+"/decision",{action:"decline",expectedVersion:1})).status,200);
  const ordinaryQueue=(await staff.call("/requests")).data;assert.ok(!ordinaryQueue.items.some(row=>row.reference===created[0]&&row.status==="manual_review"));
  assert.equal((await staff.call("/restrictions/"+entry,{active:false,expectedVersion:1})).status,403);
  // A legacy listed profile becomes approved in the same transaction as removal.
  await query("UPDATE patient_accounts SET approval_status='unapproved' WHERE id=?",[patientId]);
  assert.equal((await admin.call("/restrictions/"+entry,{active:false,expectedVersion:1})).status,200);
  assert.equal((await admin.call("/directory?q="+patientId)).data.items[0].profileStatus,"approved");
  assert.equal((await admin.call("/restrictions/"+entry,{active:true,expectedVersion:1})).status,409);
  await query("UPDATE patient_accounts SET approval_status='unapproved' WHERE id=?",[patientId]);
  const blockedReactivation=await admin.call("/restrictions/"+entry,{active:true,expectedVersion:2});assert.equal(blockedReactivation.status,409);assert.equal(blockedReactivation.data.error.code,"PROFILE_APPROVAL_REQUIRED");
  await query("UPDATE patient_accounts SET approval_status='approved' WHERE id=?",[patientId]);
  const restored=await createRequest({...baseInput,startsAt:available[2].startsAt},randomUUID());created.push(restored.receipt.reference);assert.equal(restored.receipt.submissionStatus,"pending");
 }finally{
  await query("UPDATE patient_accounts SET approval_status='unapproved' WHERE id=?",[patientId]);
  if(entry)await query("DELETE FROM patient_restrictions WHERE id=?",[entry]);
  for(const id of created){await query("DELETE FROM notification_outbox WHERE request_id=?",[id]);await query("DELETE FROM audit_events WHERE request_id=?",[id]);await query("DELETE FROM appointment_requests WHERE id=?",[id]);}
 }
});


test("approved and unapproved profiles book normally; active blacklisting overrides both profile labels and reservations",async()=>{
 await query("DELETE FROM rate_buckets");
 const admin=new Client();await admin.login(identities[0]);const staff=new Client();await staff.login(identities[1]);
 const directory=async()=>{const result=await admin.call("/directory?q="+patientId);assert.equal(result.status,200);return result.data.items[0];};
 let profile=await directory();assert.equal(profile.profileStatus,"unapproved");
 const initialCounts=await admin.call("/patients/profile-counts");assert.equal(initialCounts.status,200);
 assert.equal((await admin.call("/directory?status=unapproved&q="+patientId)).data.items.length,1);
 assert.equal((await admin.call("/directory?status=approved&q="+patientId)).data.items.length,0);
 assert.equal((await admin.call("/directory?status=invalid")).status,400);
 assert.equal((await staff.call("/directory?status=approved")).status,403);
 assert.equal((await staff.call("/patients/profile-counts")).status,403);
 assert.equal((await staff.call("/patients/"+patientId+"/approval",{approvalStatus:"approved",expectedVersion:profile.profileVersion})).status,403);
 const now=await databaseNow(),option=(await bookingOptions())[0];let date,available;
 for(let offset=2;offset<=6;offset++){date=now.setZone(config.zone).plus({days:offset}).toISODate();available=await slotsFor(option,date,now);if(available.length>=3)break;}
 assert.ok(available.length>=3);
 const input={locationId:option.locationId,providerId:option.providerId,typeId:option.typeId,name:"Synthetic profile state patient",email:"synthetic-patient@example.test",phone:"+12025550123",reason:"Synthetic profile state check"};
 const created=[];let entry;
 try{
  const unapproved=await createRequest({...input,startsAt:available[0].startsAt},randomUUID(),{patientId});created.push(unapproved.receipt.reference);assert.equal(unapproved.receipt.submissionStatus,"pending");
  const oldVersion=profile.profileVersion;
  const deniedApproval=await admin.call("/patients/"+patientId+"/approval",{approvalStatus:"approved",expectedVersion:oldVersion});assert.equal(deniedApproval.status,409);assert.equal(deniedApproval.data.error.code,"MANUAL_APPROVAL_DISABLED");
  assert.equal((await directory()).profileStatus,"unapproved");
  // Approved fixtures represent existing approved accounts; the admin API cannot promote them.
  await query("UPDATE patient_accounts SET approval_status='approved',approval_version=approval_version+1 WHERE id=?",[patientId]);
  profile=await directory();assert.equal(profile.profileStatus,"approved");
  assert.equal((await admin.call("/directory?status=approved&q="+patientId)).data.items.length,1);
  assert.equal((await admin.call("/directory?status=unapproved&q="+patientId)).data.items.length,0);
  const approvedCounts=await admin.call("/patients/profile-counts");assert.equal(approvedCounts.data.approved,initialCounts.data.approved+1);assert.equal(approvedCounts.data.unapproved,initialCounts.data.unapproved-1);
  const auditDay=now.setZone(config.zone).toISODate();
  assert.equal((await admin.call("/patients/"+patientId+"/approval",{approvalStatus:"unapproved",expectedVersion:oldVersion})).status,409);
  const approved=await createRequest({...input,startsAt:available[1].startsAt},randomUUID(),{patientId});created.push(approved.receipt.reference);assert.equal(approved.receipt.submissionStatus,"pending");
  assert.equal((await admin.call("/patients/"+patientId+"/approval",{approvalStatus:"unapproved",expectedVersion:profile.profileVersion})).status,409);
  assert.equal((await directory()).profileStatus,"approved");
  const added=await admin.call("/restrictions",{patientId,displayName:input.name,reason:"Synthetic restriction",identityConfirmed:true});assert.equal(added.status,200);entry=added.data.id;
  const restrictionAudit=await admin.call("/audit?"+new URLSearchParams({from:auditDay,to:auditDay,event:"patient.blacklist.added"}));assert.equal(restrictionAudit.status,200);assert.ok(restrictionAudit.data.items.some(row=>row.event==="patient.blacklist.added"));
  profile=await directory();assert.equal(profile.profileStatus,"blacklisted");assert.equal(profile.approvalStatus,"approved");
  assert.equal((await admin.call("/directory?status=approved&q="+patientId)).data.items.length,0);
  const listedCounts=await admin.call("/patients/profile-counts");assert.equal(listedCounts.data.blacklisted,initialCounts.data.blacklisted+1);assert.equal(listedCounts.data.approved,initialCounts.data.approved);
  assert.equal((await admin.call("/patients/"+patientId+"/approval",{approvalStatus:"approved",expectedVersion:profile.profileVersion})).status,409);
  const blacklisted=await createRequest({...input,startsAt:available[2].startsAt},randomUUID(),{patientId});created.push(blacklisted.receipt.reference);assert.equal(blacklisted.receipt.submissionStatus,"manual_review");
  const slots=await slotsFor(option,date,await databaseNow());assert.ok(!slots.some(s=>s.startsAt===available[0].startsAt));assert.ok(!slots.some(s=>s.startsAt===available[1].startsAt));assert.ok(slots.some(s=>s.startsAt===available[2].startsAt));
  assert.equal((await admin.call("/restrictions/"+entry,{active:false,expectedVersion:1})).status,200);
  assert.equal((await directory()).profileStatus,"approved");
 }finally{
  if(entry)await query("DELETE FROM patient_restrictions WHERE id=?",[entry]);
  await query("UPDATE patient_accounts SET approval_status='unapproved' WHERE id=?",[patientId]);
  for(const id of created){await query("DELETE FROM notification_outbox WHERE request_id=?",[id]);await query("DELETE FROM audit_events WHERE request_id=?",[id]);await query("DELETE FROM appointment_requests WHERE id=?",[id]);}
 }
});


test("declining a pending appointment releases its slot and queues a rebooking email once",async()=>{
 await query("DELETE FROM rate_buckets");
 const staff=new Client();await staff.login(identities[1]);
 const now=await databaseNow(),option=(await bookingOptions())[0];let date,slot;
 for(let offset=2;offset<=6&&!slot;offset++){
  date=now.setZone(config.zone).plus({days:offset}).toISODate();
  slot=(await slotsFor(option,date,now))[0];
 }
 assert.ok(slot);let id;
 try{
  const result=await createRequest({locationId:option.locationId,providerId:option.providerId,typeId:option.typeId,startsAt:slot.startsAt,name:"Synthetic decline test",email:"decline-test@example.test",phone:"+12025550123",reason:"Synthetic booking test"},randomUUID());
  id=result.receipt.reference;
  assert.ok(!(await slotsFor(option,date,await databaseNow())).some(s=>s.startsAt===slot.startsAt));
  const detail=(await staff.call("/requests/"+id)).data;
  assert.equal((await staff.call("/requests/"+id+"/action",{action:"decline",expectedVersion:detail.version})).status,200);
  assert.equal((await staff.call("/requests/"+id)).data.status,"declined");
  assert.ok((await slotsFor(option,date,await databaseNow())).some(s=>s.startsAt===slot.startsAt));
  assert.equal((await staff.call("/requests/"+id+"/action",{action:"decline",expectedVersion:detail.version})).status,409);
  const mails=await query("SELECT payload_enc FROM notification_outbox WHERE request_id=? AND event_type LIKE 'declined:%' AND recipient_type='patient'",[id]);
  assert.equal(mails.length,1);assert.equal(decrypt(mails[0].payload_enc).event,"declined");
 }finally{
  if(id){await query("DELETE FROM notification_outbox WHERE request_id=?",[id]);await query("DELETE FROM audit_events WHERE request_id=?",[id]);await query("DELETE FROM appointment_requests WHERE id=?",[id]);}
 }
});

test("team access filters by partial name and includes disabled staff",async()=>{
 const admin=new Client();await admin.login(identities[0]);
 const listed=await admin.call("/access?q="+encodeURIComponent("THETIC sched"));
 assert.equal(listed.status,200);
 assert.ok(listed.data.items.some(item=>item.subject===identities[1].subject));
 assert.ok(listed.data.items.every(item=>item.displayName.toLowerCase().includes("thetic sched")));
 assert.equal((await admin.call("/access?q=%25")).data.items.length,0);
 assert.equal((await admin.call("/access?offset=1000000")).data.items.length,0);
 await query("UPDATE staff_users SET enabled=0 WHERE subject=?",[identities[1].subject]);
 try {
  const disabled=await admin.call("/access?q=scheduler");
  assert.equal(disabled.status,200);
  assert.equal(disabled.data.items.find(item=>item.subject===identities[1].subject).enabled,false);
 } finally {await query("UPDATE staff_users SET enabled=1 WHERE subject=?",[identities[1].subject]);}
});


test("review blacklist confirmation uses saved approved profiles and rejects guest reviews",async()=>{
 const admin=new Client(),staff=new Client();await admin.login(identities[0]);await staff.login(identities[1]);
 const directory=async()=>(await admin.call("/directory?q="+patientId)).data.items[0];
 const path="/patients/"+patientId+"/blacklist";
 let profile=await directory(),entry;
 assert.equal((await staff.call(path,{confirmed:true,expectedVersion:profile.profileVersion})).status,403);
 assert.equal((await admin.call(path,{confirmed:true,expectedVersion:profile.profileVersion})).data.error.code,"PROFILE_APPROVAL_REQUIRED");
 try{
  await query("UPDATE patient_accounts SET approval_status='approved',approval_version=approval_version+1 WHERE id=?",[patientId]);
  profile=await directory();
  const guest=await admin.call(path,{confirmed:true,expectedVersion:profile.profileVersion,reviewId});assert.equal(guest.status,409);assert.equal(guest.data.error.code,"GUEST_REVIEW");
  const oldGuest=await admin.call("/restrictions",{reviewId,displayName:"Guest reviewer",email:"unlinked-review@example.test",reason:"Synthetic check",identityConfirmed:true});assert.equal(oldGuest.status,409);assert.equal(oldGuest.data.error.code,"GUEST_REVIEW");
  entry=newId();
  await query("INSERT INTO patient_restrictions(id,patient_id,email_hash,phone_hash,details_enc,review_id,active,version,created_by,created_at,updated_at) VALUES(?,?,NULL,NULL,?,?,0,1,?,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))",[entry,patientId,encrypt({displayName:profile.displayName,email:profile.email,reason:"Synthetic verified review link"}),reviewId,identities[0].subject]);
  await query("UPDATE patient_accounts SET approval_status='unapproved' WHERE id=?",[patientId]);
  const inactiveApproval=await admin.call("/restrictions/"+entry,{active:false,expectedVersion:1});assert.equal(inactiveApproval.status,409);assert.equal(inactiveApproval.data.error.code,"RESTRICTION_INACTIVE");
  assert.equal((await directory()).profileStatus,"unapproved");
  await query("UPDATE patient_accounts SET approval_status='approved' WHERE id=?",[patientId]);
  const [review]=await query("SELECT status,version FROM public_review_submissions WHERE id=?",[reviewId]);
  const reviewPath="/restrictions/reviews?status="+review.status+"&q="+encodeURIComponent(profile.email);
  assert.equal((await admin.call(reviewPath)).data.items.find(item=>item.id===reviewId).canBlacklist,true);
  const result=await admin.call(path,{confirmed:true,expectedVersion:profile.profileVersion,reviewId});assert.equal(result.status,200);assert.equal(result.data.id,entry);
  const [saved]=await query("SELECT active,details_enc FROM patient_restrictions WHERE id=?",[entry]);assert.equal(saved.active,1);assert.ok(decrypt(saved.details_enc).reason.includes("Administrator confirmed"));assert.equal(decrypt(saved.details_enc).email,profile.email);
  assert.equal((await directory()).profileStatus,"blacklisted");
  const filtered=await admin.call("/directory?status=blacklisted&q="+patientId);assert.equal(filtered.status,200);assert.equal(filtered.data.items.length,1);assert.equal(filtered.data.items[0].restrictionId,entry);assert.ok(filtered.data.items[0].restrictionVersion);
  assert.equal((await staff.call("/directory?status=blacklisted")).status,403);
  assert.equal((await admin.call(reviewPath)).data.items.find(item=>item.id===reviewId).canBlacklist,false);
  assert.equal((await admin.call(path,{confirmed:true,expectedVersion:profile.profileVersion,reviewId})).status,409);
  const [unchanged]=await query("SELECT status,version FROM public_review_submissions WHERE id=?",[reviewId]);assert.deepEqual(unchanged,review);
  const restored=await admin.call("/restrictions/"+filtered.data.items[0].restrictionId,{active:false,expectedVersion:filtered.data.items[0].restrictionVersion});assert.equal(restored.status,200);
  assert.equal((await directory()).profileStatus,"approved");assert.equal((await admin.call("/directory?status=blacklisted&q="+patientId)).data.items.length,0);
 }finally{
  if(entry)await query("DELETE FROM patient_restrictions WHERE id=?",[entry]);
  await query("UPDATE patient_accounts SET approval_status='unapproved' WHERE id=?",[patientId]);
 }
});


test("team access can confirm a password inline then disable and re-enable staff",async()=>{
 const admin=new Client();await admin.login(identities[0]);
 await query("UPDATE staff_sessions SET authenticated_at=DATE_SUB(UTC_TIMESTAMP(3),INTERVAL 10 MINUTE) WHERE subject=?",[identities[0].subject]);
 const body={subject:identities[1].subject,impactConfirmed:true};
 assert.equal((await admin.call("/access/disable",body)).data.error.code,"FRESH_AUTH_REQUIRED");
 const wrong=await admin.call("/auth/reauth",{currentPassword:"incorrect-synthetic-password"});assert.equal(wrong.status,403);
 assert.equal((await admin.call("/access/disable",body)).data.error.code,"FRESH_AUTH_REQUIRED");
 assert.equal((await admin.call("/auth/reauth",{currentPassword:password})).status,200);
 try{
  assert.equal((await admin.call("/access/disable",body)).status,200);
  assert.equal((await admin.call("/access?q=Synthetic%20scheduler")).data.items.find(item=>item.subject===identities[1].subject).enabled,false);
  assert.equal((await admin.call("/access/enable",body)).status,200);
  assert.equal((await admin.call("/access?q=Synthetic%20scheduler")).data.items.find(item=>item.subject===identities[1].subject).enabled,true);
  assert.equal((await admin.call("/access/disable",{subject:identities[0].subject,impactConfirmed:true})).data.error.code,"DOCTOR_ADMIN_REQUIRED");
 }finally{
  const [user]=await query("SELECT enabled FROM staff_users WHERE subject=?",[identities[1].subject]);
  if(!user.enabled)await admin.call("/access/enable",body);
 }
});
