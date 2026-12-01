import {query,pool} from "./db.mjs";
import {config} from "./config.mjs";
export async function bookingSettings(c=pool) {
 const [row]=await query("SELECT * FROM practice_booking_settings WHERE id=1",[],c);
 return {appointmentMinutes:Number(row.appointment_minutes),horizonDays:row.horizon_days===null?config.horizonDays:Number(row.horizon_days),version:Number(row.version)};
}
