CREATE TABLE IF NOT EXISTS practice_booking_settings (
 id TINYINT PRIMARY KEY,
 appointment_minutes SMALLINT NOT NULL DEFAULT 30,
 horizon_days SMALLINT NULL,
 version INT NOT NULL DEFAULT 1,
 updated_at DATETIME(3) NOT NULL
) ENGINE=InnoDB;
INSERT IGNORE INTO practice_booking_settings VALUES(1,30,NULL,1,UTC_TIMESTAMP(3));
