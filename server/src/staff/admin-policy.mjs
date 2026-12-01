import {query,SafeError} from "../db.mjs";
import {lockSecurity} from "./auth.mjs";
export const ADMIN_LIMIT=2;
export async function requireAdminSlot(c,subject="") {
 await lockSecurity(c);
 const [row]=await query("SELECT COUNT(DISTINCT subject) AS total FROM staff_grants WHERE role='administrator' AND subject<>?",[subject],c);
 if(Number(row.total)>=ADMIN_LIMIT)throw new SafeError(409,"ADMIN_LIMIT","Only two administrator accounts are allowed, including pending invitations. Remove an existing admin assignment before adding another.");
}
export async function adminCapacity(c) {
 const [row]=await query("SELECT COUNT(DISTINCT subject) AS total FROM staff_grants WHERE role='administrator'",[],c);
 return {adminLimit:ADMIN_LIMIT,adminCount:Number(row.total),adminSlotsAvailable:Math.max(0,ADMIN_LIMIT-Number(row.total))};
}
