-- Same PostgreSQL database; no changes to operational source rows.
BEGIN;
CREATE SCHEMA IF NOT EXISTS portus_color;
REVOKE ALL ON SCHEMA portus_color FROM PUBLIC;
CREATE OR REPLACE VIEW portus_color.open_batch_readings AS
SELECT b.id::text AS "batchId", b.product_id::text AS "productId", b.code AS "batchCode",
       b.opened_at AS "openedAt", r.id::text AS id, r.equipment_id::text AS "equipmentId",
       cs.id::text AS "sessionId", cs.status AS "sessionStatus", cs.station_id::text AS "stationId",
       s.code AS sector, cs.user_id::text AS "operatorId", r.value_parsed AS value,
       r.parse_failure_reason AS "parseError", r.captured_at AS "capturedAt",
       CASE WHEN cs.wavelength_equipment_id = r.equipment_id THEN cs.wavelength_nm END AS "wavelengthNm"
FROM public.batches b
LEFT JOIN public.capture_sessions cs ON cs.batch_id=b.id AND cs.status='completed'
 AND cs.sector_id IN (SELECT id FROM public.sectors WHERE code='PRODUCTION')
LEFT JOIN public.sectors s ON s.id=cs.sector_id
LEFT JOIN public.readings r ON r.capture_session_id=cs.id AND r.batch_id=b.id
WHERE b.status='open' AND NOT b.production_closed;
REVOKE ALL ON portus_color.open_batch_readings FROM PUBLIC;

CREATE SCHEMA IF NOT EXISTS color_monitor;
REVOKE ALL ON SCHEMA color_monitor FROM PUBLIC;
CREATE TABLE IF NOT EXISTS color_monitor.profiles (
 product_id text NOT NULL, revision integer NOT NULL CHECK(revision>0),
 profile jsonb NOT NULL, registered_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 registered_by text NOT NULL DEFAULT session_user, PRIMARY KEY(product_id,revision),
 CHECK(profile->>'productId'=product_id AND (profile->>'revision')::integer=revision)
);
CREATE TABLE IF NOT EXISTS color_monitor.snapshots (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, observed_at timestamptz NOT NULL,
 payload jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS color_monitor.predictions (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, snapshot_id bigint NOT NULL REFERENCES color_monitor.snapshots,
 batch_id text NOT NULL, product_id text NOT NULL, revision integer NOT NULL,
 evidence_key text NOT NULL, payload jsonb NOT NULL,
 FOREIGN KEY(product_id,revision) REFERENCES color_monitor.profiles,
 UNIQUE(batch_id,product_id,revision,evidence_key)
);
CREATE TABLE IF NOT EXISTS color_monitor.alarms (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, prediction_id bigint NOT NULL UNIQUE REFERENCES color_monitor.predictions,
 batch_id text NOT NULL, product_id text NOT NULL, scheduled_at timestamptz NOT NULL,
 issued_at timestamptz NOT NULL, tolerance_minutes numeric NOT NULL CHECK(tolerance_minutes>=0),
 baseline_reading_id text, baseline_at timestamptz
);
CREATE TABLE IF NOT EXISTS color_monitor.attendance (
 alarm_id bigint PRIMARY KEY REFERENCES color_monitor.alarms, reading_id text NOT NULL UNIQUE,
 captured_at timestamptz NOT NULL, detected_at timestamptz NOT NULL,
 delay_seconds numeric NOT NULL, late boolean NOT NULL, evidence jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS predictions_batch ON color_monitor.predictions(batch_id,id DESC);
CREATE INDEX IF NOT EXISTS alarms_batch ON color_monitor.alarms(batch_id,id DESC);
REVOKE ALL ON ALL TABLES IN SCHEMA color_monitor FROM PUBLIC;

COMMIT;
