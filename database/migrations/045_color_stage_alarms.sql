BEGIN;
CREATE TABLE color_monitor.stage_predictions (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, snapshot_id bigint NOT NULL REFERENCES color_monitor.snapshots,
 batch_id text NOT NULL, product_id text NOT NULL, stage_number smallint NOT NULL, wavelength_nm numeric NOT NULL,
 revision integer NOT NULL, evidence_key text NOT NULL, payload jsonb NOT NULL,
 FOREIGN KEY(product_id,stage_number,wavelength_nm,revision) REFERENCES color_monitor.stage_profiles,
 UNIQUE(batch_id,product_id,stage_number,wavelength_nm,revision,evidence_key)
);
CREATE TABLE color_monitor.stage_alarms (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, prediction_id bigint NOT NULL UNIQUE REFERENCES color_monitor.stage_predictions,
 batch_id text NOT NULL, product_id text NOT NULL, stage_number smallint NOT NULL, wavelength_nm numeric NOT NULL,
 scheduled_at timestamptz NOT NULL, issued_at timestamptz NOT NULL, tolerance_minutes numeric NOT NULL CHECK(tolerance_minutes>=0),
 baseline_reading_id text, baseline_at timestamptz
);
CREATE TABLE color_monitor.stage_attendance (
 alarm_id bigint PRIMARY KEY REFERENCES color_monitor.stage_alarms, reading_id text NOT NULL UNIQUE,
 captured_at timestamptz NOT NULL, detected_at timestamptz NOT NULL, delay_seconds numeric NOT NULL, late boolean NOT NULL,evidence jsonb NOT NULL
);
CREATE INDEX stage_alarms_scope ON color_monitor.stage_alarms(batch_id,product_id,stage_number,wavelength_nm);
REVOKE ALL ON color_monitor.stage_predictions,color_monitor.stage_alarms,color_monitor.stage_attendance FROM PUBLIC;
COMMIT;
