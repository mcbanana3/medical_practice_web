import {restrictionMatch,restrictionEmail,restrictionPhone} from "../patient-restrictions.mjs";
import { bookingSettings } from "../booking-settings.mjs";
import { z } from "zod";
import { query, decrypt, digest, audit, SafeError } from "../db.mjs";
import { config } from "../config.mjs";
import { databaseNow } from "../scheduling.mjs";

export function mountAdmin({ add, need, scopeSQL }) {
  add("get", "/dashboard", async (req, ctx, c) => {
    const scope = scopeSQL(ctx, "read");
    const now = (await databaseNow(c)).setZone(config.zone);
    const [counts] = await query(
      `SELECT SUM(r.status='pending') AS pending,
       SUM(r.status='approved' AND r.starts_at>=? AND r.starts_at<?) AS today,
       SUM(r.status IN ('pending','approved') AND r.starts_at>=?) AS upcoming
       FROM appointment_requests r WHERE (${scope.sql})`,
      [now.startOf("day").toUTC().toJSDate(), now.plus({days:1}).startOf("day").toUTC().toJSDate(), now.toJSDate(), ...scope.params], c);
    const reviewScope = scopeSQL(ctx, "reviews_moderate", "r");
    const [reviews] = await query(`SELECT COUNT(*) AS count FROM public_review_submissions r WHERE r.status='pending' AND (${reviewScope.sql})`, reviewScope.params, c);
    let patients = null;
    if (ctx.grants.some(g => g.role === "administrator")) {
      const [row] = await query("SELECT COUNT(*) AS count FROM patient_accounts WHERE disabled_at IS NULL AND email_verified_at IS NOT NULL", [], c);
      patients = Number(row.count);
    }
    return {todayDate:now.toISODate(),pending:Number(counts.pending || 0), today:Number(counts.today || 0), upcoming:Number(counts.upcoming || 0), reviews:Number(reviews.count), patients, clinicTimeZone:config.zone};
  });

  add("get", "/directory", async (req, ctx, c) => {
    need(ctx, "access");
    const q = z.object({offset:z.coerce.number().int().min(0).max(100000).default(0), q:z.string().trim().max(254).optional(),status:z.enum(["approved","unapproved"]).optional()}).strict().parse(req.query);
    const term = (q.q || "").toLowerCase();
    const byReference = /^[a-f0-9]{32}$/.test(term);
    const byEmail = z.string().email().safeParse(term).success;
    const paged = !term || byReference || byEmail;
    const condition = byReference ? "WHERE id=?" : byEmail ? "WHERE email_hash=?" : "";
    const params = byReference ? [term] : byEmail ? [digest("patient-email:" + term)] : [];
    if(q.status){
      const restrictions=await query("SELECT patient_id,email_hash,phone_hash FROM patient_restrictions WHERE active=1",[],c);
      const ids=new Set(restrictions.map(r=>r.patient_id)),emails=new Set(restrictions.map(r=>r.email_hash).filter(Boolean)),phones=new Set(restrictions.map(r=>r.phone_hash).filter(Boolean));
      const items=[];let scanned=0,matched=0,more=false;
      const where=condition?condition+" AND approval_status=?":"WHERE approval_status=?";
      scan:for(;;){
        const rows=await query(`SELECT id,profile_enc,created_at,email_verified_at,disabled_at,approval_status,approval_version,(SELECT details_enc FROM patient_details WHERE patient_id=patient_accounts.id) AS contact_details FROM patient_accounts ${where} ORDER BY created_at DESC,id LIMIT 250 OFFSET ?`,[...params,q.status,scanned],c);
        for(const row of rows){
          const profile=decrypt(row.profile_enc),phone=row.contact_details?decrypt(row.contact_details).phone:"";
          if(!paged&&![row.id,profile.displayName,profile.email].some(value=>String(value||"").toLowerCase().includes(term)))continue;
          if(ids.has(row.id)||emails.has(restrictionEmail(profile.email))||phones.has(restrictionPhone(phone)))continue;
          if(matched++<q.offset)continue;
          if(items.length===50){more=true;break scan;}
          items.push({reference:row.id,displayName:profile.displayName||"",email:profile.email,verified:Boolean(row.email_verified_at),disabled:Boolean(row.disabled_at),createdAt:row.created_at,approvalStatus:row.approval_status,profileStatus:row.approval_status,profileVersion:row.approval_version});
        }
        if(rows.length<250)break;scanned+=250;
      }
      await audit(c,null,ctx.subject,"admin.patient_directory.viewed",{offset:q.offset,status:q.status});
      return {items,nextOffset:more?q.offset+50:null,truncated:false};
    }
    // Browse all accounts with SQL pagination. Encrypted name searches are bounded;
    // exact email/reference lookups can always find older records.
    const rows = await query(
      `SELECT id,profile_enc,created_at,email_verified_at,disabled_at,approval_status,approval_version,(SELECT details_enc FROM patient_details WHERE patient_id=patient_accounts.id) AS contact_details FROM patient_accounts ${condition} ORDER BY created_at DESC,id LIMIT ? OFFSET ?`,
      [...params, paged ? 51 : 10001, paged ? q.offset : 0], c);
    const matches = rows.map(row => {
      const profile = decrypt(row.profile_enc);
      return {reference:row.id, displayName:profile.displayName || "", email:profile.email, verified:Boolean(row.email_verified_at), disabled:Boolean(row.disabled_at), createdAt:row.created_at,approvalStatus:row.approval_status,profileVersion:row.approval_version,contactPhone:row.contact_details?decrypt(row.contact_details).phone||"":""};
    }).filter(row => paged || [row.reference,row.displayName,row.email].some(value => String(value).toLowerCase().includes(term)));
    await audit(c, null, ctx.subject, "admin.patient_directory.viewed", {offset:q.offset});
    const start = paged ? 0 : q.offset;
    const items=await Promise.all(matches.slice(start,start+50).map(async({contactPhone,...item})=>{
      const restriction=await restrictionMatch(c,{patientId:item.reference,email:item.email,phone:contactPhone});
      return {...item,profileStatus:restriction?"blacklisted":item.approvalStatus};
    }));
    return {items, nextOffset:matches.length>start+50?q.offset+50:null, truncated:!paged && rows.length>10000};
  });

  add("get","/patients/profile-counts",async(req,ctx,c)=>{
    need(ctx,"access");
    const restrictions=await query("SELECT patient_id,email_hash,phone_hash FROM patient_restrictions WHERE active=1",[],c);
    const ids=new Set(restrictions.map(r=>r.patient_id).filter(Boolean)),emails=new Set(restrictions.map(r=>r.email_hash).filter(Boolean)),phones=new Set(restrictions.map(r=>r.phone_hash).filter(Boolean));
    const counts={approved:0,unapproved:0,blacklisted:0};let after="";
    for(;;){
      const rows=await query("SELECT p.id,p.approval_status,p.profile_enc,d.details_enc FROM patient_accounts p LEFT JOIN patient_details d ON d.patient_id=p.id WHERE p.id>? ORDER BY p.id LIMIT 1000",[after],c);
      for(const row of rows){
        const profile=decrypt(row.profile_enc),details=row.details_enc?decrypt(row.details_enc):{};
        const listed=ids.has(row.id)||emails.has(restrictionEmail(profile.email))||phones.has(restrictionPhone(details.phone));
        counts[listed?"blacklisted":row.approval_status]++;
      }
      if(rows.length<1000)break;after=rows[rows.length-1].id;
    }
    return counts;
  });

  add("post","/patients/:id/approval",async(req,ctx,c)=>{
    need(ctx,"access");
    const patientId=z.string().regex(/^[a-f0-9]{32}$/).parse(req.params.id);
    const body=z.object({approvalStatus:z.enum(["approved","unapproved"]),expectedVersion:z.number().int().positive()}).strict().parse(req.body);
    // Match the booking/restriction lock order before locking the account.
    await query("SELECT id FROM providers ORDER BY id FOR UPDATE",[],c);
    const [patient]=await query("SELECT profile_enc,approval_status,approval_version FROM patient_accounts WHERE id=? FOR UPDATE",[patientId],c);
    if(!patient)throw new SafeError(404,"PATIENT_UNAVAILABLE","This patient profile is unavailable.");
    if(Number(patient.approval_version)!==body.expectedVersion)throw new SafeError(409,"PROFILE_CHANGED","This profile changed. Reload and review it again.");
    if(body.approvalStatus!=="approved")throw new SafeError(409,"APPROVAL_PERMANENT","Profiles can be approved but cannot be changed back to unapproved.");
    const [details]=await query("SELECT details_enc FROM patient_details WHERE patient_id=?",[patientId],c);
    if(await restrictionMatch(c,{patientId,email:decrypt(patient.profile_enc).email,phone:details?decrypt(details.details_enc).phone:""}))throw new SafeError(409,"PROFILE_BLACKLISTED","Remove the active blacklist entry before changing profile approval.");
    if(patient.approval_status==="approved")return {message:"This profile is already approved."};
    await query("UPDATE patient_accounts SET approval_status=?,approval_version=approval_version+1 WHERE id=?",[body.approvalStatus,patientId],c);
    const auditGrant=ctx.grants.find(g=>g.role==="administrator");
    await audit(c,null,ctx.subject,"patient.profile.approval_changed",{locationId:Number(auditGrant.locationId),providerId:Number(auditGrant.providerId),patientReference:patientId,approvalStatus:body.approvalStatus});
    return {message:"Profile marked approved. Normal booking remains enabled."};
  });

  add("get", "/practice", async (req, ctx, c) => {
    need(ctx, "settings");
    const scope = scopeSQL(ctx, "settings", "b");
    const providers = await query(`SELECT DISTINCT p.id,p.name,l.name AS location FROM booking_options b JOIN providers p ON p.id=b.provider_id JOIN locations l ON l.id=b.location_id WHERE (${scope.sql}) ORDER BY p.name`, scope.params, c);
    return {providers, clinicTimeZone:config.zone, ...await bookingSettings(c)};
  });
  add("post", "/practice/booking-settings", async (req,ctx,c)=>{
    need(ctx,"settings");
    const body=z.object({appointmentMinutes:z.union([z.literal(15),z.literal(20),z.literal(30),z.literal(45),z.literal(60)]),horizonDays:z.number().int().min(1).max(365),expectedVersion:z.number().int().positive()}).strict().parse(req.body);
    // Serialize with bookings and reschedules before changing the global policy.
    await query("SELECT id FROM providers ORDER BY id FOR UPDATE",[],c);
    const [current]=await query("SELECT version FROM practice_booking_settings WHERE id=1 FOR UPDATE",[],c);
    if(Number(current.version)!==body.expectedVersion)throw new SafeError(409,"SETTINGS_CHANGED","Booking settings changed in another window. Reload and try again.");
    await query("UPDATE practice_booking_settings SET appointment_minutes=?,horizon_days=?,version=version+1,updated_at=UTC_TIMESTAMP(3) WHERE id=1",[body.appointmentMinutes,body.horizonDays],c);
    await audit(c,null,ctx.subject,"practice.booking_settings.updated",{appointmentMinutes:body.appointmentMinutes,horizonDays:body.horizonDays});
    return {message:"Booking settings saved. New appointment requests now use these settings.",...await bookingSettings(c)};
  });

}
