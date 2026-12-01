ALTER TABLE appointment_requests MODIFY COLUMN status ENUM('pending','approved','declined','expired','cancelled','completed','no_show','manual_review') NOT NULL;
CREATE TABLE IF NOT EXISTS patient_restrictions (
 id CHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
 patient_id CHAR(32) NULL,
 email_hash CHAR(64) NULL,
 phone_hash CHAR(64) NULL,
 details_enc TEXT NOT NULL,
 review_id CHAR(32) NULL,
 active BOOLEAN NOT NULL DEFAULT TRUE,
 version INT NOT NULL DEFAULT 1,
 created_by VARCHAR(255) NOT NULL,
 created_at DATETIME(3) NOT NULL,
 updated_at DATETIME(3) NOT NULL,
 UNIQUE KEY restriction_email(email_hash),
 UNIQUE KEY restriction_phone(phone_hash),
 UNIQUE KEY restriction_patient(patient_id)
) ENGINE=InnoDB;
