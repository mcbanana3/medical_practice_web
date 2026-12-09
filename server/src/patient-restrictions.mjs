import {query,digest} from "./db.mjs";
import {normalizeUsPhone} from "../../shared/contact.js";
export const restrictionEmail=email=>email?digest("restriction-email:"+email.trim().toLowerCase()):null;
export const restrictionPhone=phone=>normalizeUsPhone(phone)?digest("restriction-phone:"+normalizeUsPhone(phone)):null;
export async function restrictionMatch(c,{email,phone,patientId}) {
 const [match]=await query("SELECT id,version FROM patient_restrictions WHERE active=1 AND (email_hash=? OR phone_hash=? OR patient_id=?) LIMIT 1",[restrictionEmail(email),restrictionPhone(phone),patientId||null],c);
 return match||null;
}
