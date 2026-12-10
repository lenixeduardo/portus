BEGIN;
CREATE TABLE IF NOT EXISTS color_monitor.stage_profiles (
 product_id text NOT NULL, stage_number smallint NOT NULL CHECK(stage_number BETWEEN 1 AND 4),
 wavelength_nm numeric NOT NULL CHECK(wavelength_nm>0 AND wavelength_nm<=1500),
 revision integer NOT NULL CHECK(revision>0), profile jsonb NOT NULL,
 registered_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(product_id,stage_number,wavelength_nm,revision),
 CHECK(profile->>'productId'=product_id AND (profile->>'stageNumber')::integer=stage_number AND (profile->>'wavelengthNm')::numeric=wavelength_nm AND (profile->>'revision')::integer=revision)
);
REVOKE ALL ON color_monitor.stage_profiles FROM PUBLIC;
COMMIT;
