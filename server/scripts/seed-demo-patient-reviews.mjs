import {randomUUID,randomBytes} from "node:crypto";
import {config} from "../src/config.mjs";
import {pool,query,transaction,encrypt,decrypt,digest} from "../src/db.mjs";
import {bookingOptions,databaseNow} from "../src/scheduling.mjs";
import {hashPassword} from "../src/auth/passwords.mjs";
import {restrictionEmail,restrictionPhone} from "../src/patient-restrictions.mjs";
import {mountRestrictions} from "../src/staff/restrictions.mjs";
import {mountOperations} from "../src/staff/operations.mjs";
import {need,scoped,scopeSQL} from "../src/staff/index.mjs";

const marker="linked-review-demo-v1";
const id=(kind,index)=>digest(`${marker}:${kind}:${index}`).slice(0,32);
try {
 if(!process.argv.includes("--generate"))throw new Error("Run with --generate to add the synthetic review demo.");
 if(config.production||!['localhost','127.0.0.1'].includes(new URL(config.origin).hostname))throw new Error("This script only seeds a local non-production database.");
 const passwordHash=await hashPassword(randomBytes(32).toString("hex"));
 const result=await transaction(async c=>{
  const option=(await bookingOptions(c))[0];if(!option)throw new Error("No configured appointment option.");
  const [admin]=await query("SELECT g.subject FROM staff_grants g JOIN staff_users u ON u.subject=g.subject WHERE g.role='administrator' AND u.enabled=1 ORDER BY g.subject LIMIT 1",[],c);
  if(!admin)throw new Error("An existing administrator is required.");
  const now=await databaseNow(c),created=[];
  for(let index=1;index<=10;index++){
   const patientId=id("patient",index),reviewId=id("review",index);
   const email=`linked-review-demo-${String(index).padStart(2,"0")}@example.test`,name=`Demo Review Patient ${String(index).padStart(2,"0")}`,phone=`+121255501${String(index-1).padStart(2,"0")}`;
   const [exists]=await query("SELECT id FROM patient_accounts WHERE id=? OR email_hash=?",[patientId,digest("patient-email:"+email)],c);
   if(exists){created.push({name,email,existing:true});continue;}
   const rating=(index-1)%5+1,status=index<=5?"pending":"approved";
   const raw={displayName:name,rating,text:`SYNTHETIC DEMO REVIEW — ${rating} stars. Created only to test review filters, linked patient details, appointment history, and administrator blacklist controls. This is not a real patient experience.`};
   await query("INSERT INTO patient_accounts(id,email_hash,profile_enc,password_hash,email_verified_at,auth_version,created_at,approval_status,approval_version) VALUES(?,?,?,?,?,1,?,'approved',1)",[patientId,digest("patient-email:"+email),encrypt({displayName:name,email}),passwordHash,now.toJSDate(),now.toJSDate()],c);
   await query("INSERT INTO patient_details(patient_id,details_enc,version,updated_at) VALUES(?,?,1,?)",[patientId,encrypt({displayName:name,phone,dateOfBirth:"1985-01-15",address:"Synthetic demo address — not a real residence",emergencyContactName:"Demo Contact",emergencyContactRelationship:"Synthetic example",emergencyContactPhone:"+12125550199",heightCm:170,weightKg:70,allergies:"Synthetic demonstration only",medications:"Synthetic demonstration only",conditions:"Synthetic demonstration only",medicalHistory:"Synthetic example. No real clinical information."}),now.toJSDate()],c);
   for(let visit=0;visit<2;visit++){
    const requestId=id("appointment-"+visit,index),start=now.minus({days:20+index*2+visit}).set({hour:10,minute:0,second:0,millisecond:0}),end=start.plus({minutes:option.durationMinutes});
    await query("INSERT INTO appointment_requests(id,idempotency_key,payload_hash,location_id,provider_id,type_id,starts_at,ends_at,contact_enc,status,version,receipt_json,created_at) VALUES(?,?,?,?,?,?,?,?,?,'completed',1,?,?)",[requestId,randomUUID(),digest(marker+requestId),option.locationId,option.providerId,option.typeId,start.toJSDate(),end.toJSDate(),encrypt({name,email,phone,reason:"Synthetic completed visit for linked-review demo"}),JSON.stringify({reference:requestId,submissionStatus:"completed",clinicTimeZone:config.zone}),start.minus({days:2}).toJSDate()],c);
    await query("INSERT INTO patient_request_links(request_id,patient_id,linked_at) VALUES(?,?,?)",[requestId,patientId,start.toJSDate()],c);
    await query("INSERT INTO appointment_patient_notes(id,request_id,author,note_enc,created_at) VALUES(?,?,?,?,?)",[id("note-"+visit,index),requestId,admin.subject,encrypt({text:"Synthetic demo follow-up note. Not medical advice."}),end.toJSDate()],c);
   }
   const checks={authenticityConfirmed:true,permissionConfirmed:true,privacyChecked:true,neutralModerationConfirmed:true};
   await query("INSERT INTO public_review_submissions(id,submission_key,payload_hash,location_id,provider_id,status,version,submission_enc,publication_consent,withdraw_hash,public_json,checks_json,moderated_by,approved_at,created_at,updated_at) VALUES(?,?,?,?,?,?,1,?,1,?,?,?,?,?,?,?)",[reviewId,digest(marker+reviewId),digest(JSON.stringify(raw)),option.locationId,option.providerId,status,encrypt(raw),digest(randomUUID()),status==="approved"?JSON.stringify(raw):null,status==="approved"?JSON.stringify(checks):null,status==="approved"?admin.subject:null,status==="approved"?now.toJSDate():null,now.toJSDate(),now.toJSDate()],c);
   // Existing review identity checks are stored with restriction history. Inactive
   // records link the demo identity without imposing a blacklist restriction.
   await query("INSERT INTO patient_restrictions(id,patient_id,email_hash,phone_hash,details_enc,review_id,active,version,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,0,1,?,?,?)",[id("identity",index),patientId,restrictionEmail(email),restrictionPhone(phone),encrypt({displayName:name,email,phone,reason:"Synthetic review identity link only; this patient is approved and is not blacklisted."}),reviewId,admin.subject,now.toJSDate(),now.toJSDate()],c);
   created.push({name,email,status,rating,existing:false});
  }
  const routes=new Map();mountRestrictions({need,add:(method,path,handler)=>routes.set(method+path,handler)});
  const grants=await query("SELECT role,location_id AS locationId,provider_id AS providerId FROM staff_grants WHERE subject=?",[admin.subject],c);
  for(const status of ["pending","approved"]){
   const response=await routes.get("get/restrictions/reviews")({query:{status,q:"linked-review-demo-"}},{subject:admin.subject,grants},c);
   if(response.items.length!==5||response.items.some(item=>!item.patientReference))throw new Error("The linked review lookup did not return all demo patient profiles.");
  }
  mountOperations({need,scoped,scopeSQL,add:(method,path,handler)=>routes.set(method+path,handler)});
  for(let index=1;index<=10;index++){
   const req={params:{id:id("patient",index)}},ctx={subject:admin.subject,grants};
   const details=await routes.get("get/patients/:id")(req,ctx,c);
   const medical=await routes.get("get/patients/:id/medical")(req,ctx,c);
   if(details.patient.reference!==req.params.id||details.appointments.length<2||!medical.details.medicalHistory)throw new Error("A demo patient's details or appointment history could not be opened.");
  }
  return created;
 });
 console.log(JSON.stringify({message:"Linked synthetic review demo ready. No email jobs or active blacklist restrictions were created.",patients:result},null,2));
}catch(error){console.error(error.message);process.exitCode=1;}finally{await pool.end();}
