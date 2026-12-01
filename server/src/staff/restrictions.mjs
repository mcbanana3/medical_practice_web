import {z} from "zod";
import {query,encrypt,decrypt,newId,SafeError,audit,digest} from "../db.mjs";
import {restrictionEmail,restrictionPhone,restrictionMatch} from "../patient-restrictions.mjs";
import {normalizeUsPhone,validEmail} from "../../../shared/contact.js";
import {findOption,slotsFor,databaseNow} from "../scheduling.mjs";
import {config} from "../config.mjs";
import {enqueueNotifications} from "../notifications.mjs";
import {DateTime} from "luxon";

const ref=z.string().regex(/^[a-f0-9]{32}$/);
const auditScope=ctx=>{const grant=ctx.grants.find(g=>g.role==="administrator");return {locationId:Number(grant.locationId),providerId:Number(grant.providerId)};};
const fail=(code,message,status=409)=>{throw new SafeError(status,code,message);};
async function requireApprovedProfiles(c,{patientId,emailHash,phoneHash}) {
 const rows=await query("SELECT p.id,p.profile_enc,d.details_enc FROM patient_accounts p LEFT JOIN patient_details d ON d.patient_id=p.id WHERE p.approval_status='unapproved'",[],c);
 for(const row of rows){
  const email=decrypt(row.profile_enc).email,phone=row.details_enc?decrypt(row.details_enc).phone:"";
  if(row.id===patientId||(emailHash&&restrictionEmail(email)===emailHash)||(phoneHash&&restrictionPhone(phone)===phoneHash))
   fail("PROFILE_APPROVAL_REQUIRED","Approve this patient profile before adding or reactivating a blacklist restriction.");
 }
}
export function mountRestrictions({add,need}) {
 add("get","/restrictions/reviews",async(req,ctx,c)=>{
  need(ctx,"access");
  const input=z.object({status:z.enum(["pending","approved","rejected","withdrawn"]).default("pending"),q:z.string().trim().max(254).default(""),rating:z.coerce.number().int().min(1).max(5).optional(),offset:z.coerce.number().int().min(0).max(100000).default(0)}).strict().parse(req.query);
  const term=input.q.toLowerCase(),items=[];let scanned=0,matched=0,more=false;
  const links=await query("SELECT review_id,patient_id,details_enc FROM patient_restrictions WHERE review_id IS NOT NULL",[],c);
  const linked=new Map(links.map(row=>[row.review_id,row]));
  scan:for(;;){
   const rows=await query("SELECT * FROM public_review_submissions WHERE status=? ORDER BY created_at DESC,id DESC LIMIT 250 OFFSET ?",[input.status,scanned],c);
   for(const row of rows){
    need(ctx,"reviews_moderate",Number(row.location_id),Number(row.provider_id));
    const raw=decrypt(row.submission_enc),link=linked.get(row.id),contact=link?decrypt(link.details_enc):null;
    if(input.rating&&raw.rating!==input.rating)continue;
    let patient=null;
    if(link){const [account]=await query("SELECT id,profile_enc FROM patient_accounts WHERE id=? OR email_hash=? LIMIT 1",[link.patient_id||null,contact.email?digest("patient-email:"+contact.email.trim().toLowerCase()):null],c);patient=account;}
    const profile=patient?decrypt(patient.profile_enc):null;
    if(term&&![raw.displayName,raw.text,contact?.email,profile?.email,profile?.displayName].some(value=>String(value||"").toLowerCase().includes(term)))continue;
    if(matched++<input.offset)continue;
    if(items.length===50){more=true;break scan;}
    items.push({id:row.id,displayName:raw.displayName,text:raw.text,rating:raw.rating,createdAt:row.created_at.toISOString(),patientReference:patient?.id||null,patientEmail:profile?.email||contact?.email||null});
   }
   if(rows.length<250)break;scanned+=250;
  }
  return {items,nextOffset:more?input.offset+50:null,clinicTimeZone:config.zone};
 });
 add("get","/restrictions",async(req,ctx,c)=>{
  need(ctx,"access");
  const {offset}=z.object({offset:z.coerce.number().int().min(0).max(100000).default(0)}).strict().parse(req.query);
  const rows=await query("SELECT * FROM patient_restrictions ORDER BY active DESC,updated_at DESC,id LIMIT 51 OFFSET ?",[offset],c);
  return {items:rows.slice(0,50).map(r=>({id:r.id,patientId:r.patient_id,reviewId:r.review_id,active:Boolean(r.active),version:r.version,createdAt:r.created_at,...decrypt(r.details_enc)})),nextOffset:rows.length>50?offset+50:null};
 });
 add("post","/restrictions",async(req,ctx,c)=>{
  need(ctx,"access");
  const body=z.object({patientId:ref.optional(),reviewId:ref.optional(),displayName:z.string().trim().min(1).max(100),email:z.string().trim().max(254).default(""),phone:z.string().trim().max(32).default(""),reason:z.string().trim().min(3).max(1000),identityConfirmed:z.literal(true)}).strict().parse(req.body);
  await query("SELECT id FROM providers ORDER BY id FOR UPDATE",[],c);
  let email=body.email.toLowerCase(),phone=body.phone;
  if(body.patientId){
   const [patient]=await query("SELECT profile_enc FROM patient_accounts WHERE id=?",[body.patientId],c);
   if(!patient)fail("PATIENT_UNAVAILABLE","Select an existing patient account.",404);
   email=decrypt(patient.profile_enc).email;
   const [details]=await query("SELECT details_enc FROM patient_details WHERE patient_id=?",[body.patientId],c);
   phone=details?decrypt(details.details_enc).phone||phone:phone;
  }
  if(body.reviewId){
   const [review]=await query("SELECT location_id,provider_id FROM public_review_submissions WHERE id=?",[body.reviewId],c);
   if(!review)fail("REVIEW_UNAVAILABLE","The review is unavailable.",404);
   need(ctx,"access",Number(review.location_id),Number(review.provider_id));
  }
  if(email&&!validEmail(email))fail("EMAIL_INVALID","Enter a valid email address.",400);
  if(phone&&!normalizeUsPhone(phone))fail("PHONE_INVALID","Enter a valid US phone number.",400);
  phone=normalizeUsPhone(phone);
  if(!email&&!phone)fail("CONTACT_REQUIRED","Provide a verified patient account, email, or phone number.",400);
  await requireApprovedProfiles(c,{patientId:body.patientId,emailHash:restrictionEmail(email),phoneHash:restrictionPhone(phone)});
  const [existing]=await query("SELECT id FROM patient_restrictions WHERE email_hash=? OR phone_hash=? OR patient_id=?",[restrictionEmail(email),restrictionPhone(phone),body.patientId||null],c);
  if(existing)fail("RESTRICTION_EXISTS","This contact already has a blacklist record. Use that record to activate or remove the restriction.");
  const id=newId();
  await query("INSERT INTO patient_restrictions(id,patient_id,email_hash,phone_hash,details_enc,review_id,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))",[id,body.patientId||null,restrictionEmail(email),restrictionPhone(phone),encrypt({displayName:body.displayName,email,phone,reason:body.reason}),body.reviewId||null,ctx.subject],c);
  await audit(c,null,ctx.subject,"patient.blacklist.added",{...auditScope(ctx),restrictionId:id,patientReference:body.patientId||null,reviewReference:body.reviewId||null});
  return {id,message:"Added to the patient blacklist. Future matching requests require admin review and do not reserve time. Existing appointments were not changed."};
 });
 add("post","/restrictions/:id",async(req,ctx,c)=>{
  need(ctx,"access");const id=ref.parse(req.params.id);
  const body=z.object({active:z.boolean(),expectedVersion:z.number().int().positive()}).strict().parse(req.body);
  await query("SELECT id FROM providers ORDER BY id FOR UPDATE",[],c);
  const [row]=await query("SELECT version,patient_id,email_hash,phone_hash,details_enc FROM patient_restrictions WHERE id=? FOR UPDATE",[id],c);
  if(!row||row.version!==body.expectedVersion)fail("RESTRICTION_CHANGED","Reload the blacklist before making this change.");
  if(body.active)await requireApprovedProfiles(c,{patientId:row.patient_id,emailHash:row.email_hash,phoneHash:row.phone_hash});
  await query("UPDATE patient_restrictions SET active=?,version=version+1,updated_at=UTC_TIMESTAMP(3) WHERE id=?",[body.active?1:0,id],c);
  if(!body.active){
   const contact=decrypt(row.details_enc);
   const [patient]=await query("SELECT id,profile_enc,approval_status FROM patient_accounts WHERE id=? OR email_hash=? LIMIT 1 FOR UPDATE",[row.patient_id||null,contact.email?digest("patient-email:"+contact.email.trim().toLowerCase()):null],c);
   if(patient){
    const [details]=await query("SELECT details_enc FROM patient_details WHERE patient_id=?",[patient.id],c);
    if(await restrictionMatch(c,{patientId:patient.id,email:decrypt(patient.profile_enc).email,phone:details?decrypt(details.details_enc).phone:""}))fail("OTHER_RESTRICTION_ACTIVE","Another active blacklist entry still matches this patient. Review that entry before changing the profile to approved.");
    if(patient.approval_status!=="approved"){
     await query("UPDATE patient_accounts SET approval_status='approved',approval_version=approval_version+1 WHERE id=?",[patient.id],c);
     await audit(c,null,ctx.subject,"patient.profile.approval_changed",{...auditScope(ctx),patientReference:patient.id,approvalStatus:"approved"});
    }
   }
  }
  await audit(c,null,ctx.subject,body.active?"patient.blacklist.activated":"patient.blacklist.removed",{...auditScope(ctx),restrictionId:id});
  return {message:body.active?"Blacklist entry activated.":"Changed to approved. The blacklist restriction was removed; new bookings use the normal process."};
 });
 add("get","/restrictions/requests",async(req,ctx,c)=>{
  need(ctx,"access");const {offset}=z.object({offset:z.coerce.number().int().min(0).max(100000).default(0)}).strict().parse(req.query);
  const rows=await query("SELECT * FROM appointment_requests WHERE status='manual_review' ORDER BY created_at DESC,id LIMIT 51 OFFSET ?",[offset],c);
  return {items:rows.slice(0,50).map(r=>({reference:r.id,version:r.version,startsAt:r.starts_at,endsAt:r.ends_at,patient:decrypt(r.contact_enc)})),nextOffset:rows.length>50?offset+50:null,clinicTimeZone:config.zone};
 });
 add("post","/restrictions/requests/:id/decision",async(req,ctx,c)=>{
  need(ctx,"access");const id=ref.parse(req.params.id);
  const body=z.object({action:z.enum(["allow","decline"]),expectedVersion:z.number().int().positive()}).strict().parse(req.body);
  const [initial]=await query("SELECT provider_id FROM appointment_requests WHERE id=?",[id],c);
  if(!initial)fail("REQUEST_UNAVAILABLE","The request is unavailable.",404);
  await query("SELECT id FROM providers WHERE id=? FOR UPDATE",[initial.provider_id],c);
  const [row]=await query("SELECT * FROM appointment_requests WHERE id=? FOR UPDATE",[id],c);
  need(ctx,"access",row.location_id,row.provider_id);
  if(row.status!=="manual_review"||row.version!==body.expectedVersion)fail("REQUEST_CHANGED","Reload this request before acting.");
  if(body.action==="allow"){
   const option=await findOption({locationId:row.location_id,providerId:row.provider_id,typeId:row.type_id},c);
   const now=await databaseNow(c),date=DateTime.fromJSDate(row.starts_at,{zone:config.zone}).toISODate();
   const available=await slotsFor(option,date,now,c);
   if(!available.some(s=>Date.parse(s.startsAt)===row.starts_at.getTime()&&Date.parse(s.endsAt)===row.ends_at.getTime()))fail("SLOT_UNAVAILABLE","This requested time is no longer available. Contact the patient to arrange a different time.");
  }
  const status=body.action==="allow"?"pending":"declined";
  await query("UPDATE appointment_requests SET status=?,version=version+1 WHERE id=?",[status,id],c);
  await enqueueNotifications(c,id,body.action==="allow"?"requested":"manual_review_declined",decrypt(row.contact_enc).email);
  await audit(c,id,ctx.subject,"patient.blacklist.request."+body.action,{from:"manual_review",to:status});
  return {message:body.action==="allow"?"Request released to the normal approval queue. Its time is now reserved pending approval.":"Request declined. Patient notification queued."};
 });
}
