# Practice team portals

Doctor/admin accounts sign in at **/admin/login** and open **/admin**, with a dedicated dashboard for team access, practice settings, working hours, and activity. Appointments, patients, and reviews live in /staff; old /admin links to those pages redirect there. Staff accounts continue to use **/staff/login** and **/staff**. Admins can also sign in at /staff/login using the same credentials and work in /staff with their full saved permissions. Staff accounts cannot use /admin/login. The shared session lets admins switch portals without another sign-in. Password setup, recovery, and email verification use the corresponding /admin or /staff routes. Public team registration is unavailable.

Administrator accounts have no fixed count limit. Authorized administrators can invite additional administrators. Fresh authentication, scoped grant checks, the protected doctor account, and last-administrator safeguards remain enforced. The initial provisioning CLI is still restricted to first-time setup.

The synthetic test admin created by the earlier data generator was converted to limited staff so the second real administrator position is available. No second real admin was created automatically.

## Permissions

- Staff: appointment queue/calendar/details, approve/decline/cancel, patient-agreed rescheduling, review invitations, review moderation, attendance outcomes and patient-visible appointment notes, own account/password/sessions.
- Admin: all staff actions plus registered patient directory and profile/medical information, doctor/practice information, working hours and closures, verified guest-request linking, team invitations/roles/account disabling, activity history and appointment email delivery status.
- Admin permissions include medical access. Legacy clinician grants have the same limited operational permissions as staff; they no longer grant medical access. Legacy audit-only grants retain their specific audit permission.
- Existing location/provider grants continue to constrain appointment and review access. The admin patient directory covers registered patients in this single-practice application, including patients without appointments.
- Doctor/practice contact information is displayed from the published site content. This release does not add a CMS for editing that content; schedule changes use the availability editor.

Both the API and frontend import shared/staff-permissions.js. Direct API access must pass the saved role and resource-grant checks; hiding navigation is not authorization. Existing sessions re-read grants from the database. The backend must be restarted when deploying permission-code changes.

## Review invitations

Open an appointment detail page and choose **Send review request**. Available for completed appointments, or approved appointments after their end time. The confirmation shows the recipient. The email asks for optional, honest feedback and links to /reviews#share-review.

Each appointment has one persistent outbox deduplication key. Repeated clicks, concurrent submissions, and retries cannot queue additional invitations. Status shows pending/processing/sent/failed; sent means accepted by SMTP, not proof of inbox delivery. Delivery uses the existing email worker and configured SMTP (currently Mailpit). No clinical reason is included.

## Validation

- npm test (frontend)
- npm test in server (dedicated _test database)
- node scripts/check-staff-portal.mjs (role/route rendering)
- node scripts/check-patient-portal.mjs (patient portal regression)
- npm run build

Do not put passwords, recovery codes, or session tokens in source control. Use the existing staff-admin provisioning script only when creating the initial administrator; subsequent accounts can be invited from Admin → Team access.

## Appointment queues

Dashboards count pending requests across all dates and show a five-request preview. The queue opens without date restrictions, so older and distant pending requests remain visible. Optional date filters require both endpoints and allow up to 93 inclusive clinic-local days. Reset filters returns to all dates. Status totals apply to the same date/resource/search filters as the list. Appointment rows show the booking contact’s name, email, phone, and visit reason; they work for guest and registered bookings. Encrypted contact columns are never returned by the list API.

## Expiry, outcomes, and shared notes

The appointment email worker automatically expires pending requests when their scheduled start time arrives, using provider locks to serialize with staff decisions. Future pending requests stay reserved. Approved appointments are never automatically expired. Expiry closes invalid linked replacements and queues status emails once. Dashboard/queue views refresh while visible every 30 seconds. Keep the worker running for automatic expiry.

Staff and admins can mark approved visits completed after the scheduled end or record nonattendance after the start. Resolve any pending replacement first. Outcomes appear in the linked patient portal.

Patient-visible notes are added from appointment detail, confirmed before publication, encrypted at rest, and retained as dated entries. They are available only through the linked patient’s authorized appointment endpoint. Private administrative notes remain separate. Emails announce that a note is available without including its text. Migration 011 is required before deploying this release.

## Doctor booking controls

Admin → Overview shows **Set up your appointments** directly on the dashboard. Select the single appointment length (15, 20, 30, 45, or 60 minutes), enter how many days ahead patients may book (1–365), and select **Save booking settings**. Thirty minutes remains the default. The same controls appear under Practice. The public booking page and new reservations use the saved length and date window, including patient rescheduling. Existing appointments retain their times and length. Pending and approved reservations continue to block overlapping time.

Only administrators can save these settings. Updates are version checked, audited, and serialized with bookings. Apply migration 012 before deploying this code. The booking window initially uses the existing environment value until first saved. Working hours and closed days are managed through the link below the booking controls.

## Date and time controls

Open **Admin → Booking calendar**. The first card releases a rolling window of 1–365 days and sets the single visit length. Select a date on the month calendar. Check **Close this whole day**, or uncheck individual appointment times. Checked means the doctor is available; booked slots remain reserved and never allow duplicate bookings. Closed regular weekdays and holidays are marked on the month calendar as well.

Choose **Review day changes** to see affected appointments, then **Save and send reschedule emails**. Newly affected pending or approved appointments receive an email with the appointment details, portal link, and practice phone number. Guests can call for assistance; returning patients can request a replacement through their portal. Existing appointments are retained until rescheduled or cancelled. Re-saving the same block does not requeue the same notice. Reopening a date or time makes it available again, subject to normal hours and existing bookings. A changed booking or schedule invalidates an older review before it can be saved.

Regular-hours changes also queue notices for newly affected appointments after the existing impact review. Apply migration 013 before deploying. All calendar changes require the administrator availability permission, are serialized with bookings, and are audited. SMTP delivery uses the configured outbox worker (currently Mailpit locally).

## Administrator patient blacklist

Admin → Patient blacklist provides patient-directory actions, identity checks from every review status, entry removal/reactivation, and flagged requests. The controls are absent from the staff workspace and API access requires the administrator access permission. Public review names and ratings do not verify identity: associate a known account or verified contact explicitly. A restriction does not change publication or cancel existing appointments.

New requests matching an active account/email/normalized US phone are saved as **manual_review** and do not reserve a slot. The patient receives a manual-review acknowledgement saying no time is reserved; the doctor receives a contact-match alert. This is a human review signal, not proof of wrongdoing. The admin can decline a request or allow it into the normal approval queue after checking current availability. Removing a restriction restores the ordinary process for future requests. Existing manual-review requests remain in the review queue until an admin acts. Email and phone details/reasons are encrypted; keyed hashes support exact matching. Changes are audited. Migration 014 is required. Delivery still uses local Mailpit until production SMTP is configured.

## Three patient profile states

Profile approval is separate from authentication and email verification. Registered profiles have an administrator label of **Approved** or **Unapproved**, and both continue to use the normal patient portal and booking flow. New profiles default to Unapproved. Migration 015 labels existing email-verified profiles Approved without changing their access. Email verification and disabled-account checks continue to apply as before.

An active account/email/phone blacklist match makes the effective profile state **Blacklisted**, regardless of its stored approval label. New matching requests still enter manual review without reserving time and notify the doctor. Manual changes from Unapproved to Approved are disabled in both the UI and API. Only approved profiles can be blacklisted. Admins can use Change to approved on a blacklisted patient to remove the restriction and restore approved status. The Patients tab shows all states; separate Approved and Unapproved tabs are not displayed. Existing appointments and historical manual-review requests are not automatically changed.
