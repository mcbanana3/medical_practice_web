CREATE TABLE IF NOT EXISTS doctor_calendar_days (
 location_id INT UNSIGNED NOT NULL,
 provider_id INT UNSIGNED NOT NULL,
 local_date DATE NOT NULL,
 closed BOOLEAN NOT NULL DEFAULT FALSE,
 PRIMARY KEY(location_id,provider_id,local_date)
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS doctor_calendar_blocks (
 location_id INT UNSIGNED NOT NULL,
 provider_id INT UNSIGNED NOT NULL,
 local_date DATE NOT NULL,
 starts_at DATETIME(3) NOT NULL,
 ends_at DATETIME(3) NOT NULL,
 PRIMARY KEY(location_id,provider_id,local_date,starts_at),
 KEY calendar_overlap(provider_id,starts_at,ends_at),
 CHECK(ends_at>starts_at)
) ENGINE=InnoDB;
