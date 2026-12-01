ALTER TABLE patient_accounts
 ADD COLUMN approval_status ENUM('approved','unapproved') NOT NULL DEFAULT 'unapproved',
 ADD COLUMN approval_version INT UNSIGNED NOT NULL DEFAULT 1;
UPDATE patient_accounts SET approval_status='approved' WHERE email_verified_at IS NOT NULL;
