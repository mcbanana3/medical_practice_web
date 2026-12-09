import {query} from "../db.mjs";
export async function adminCapacity(c) {
 const [row]=await query("SELECT COUNT(DISTINCT subject) AS total FROM staff_grants WHERE role='administrator'",[],c);
 return {adminCount:Number(row.total)};
}
