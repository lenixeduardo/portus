-- Apply only to a dedicated monitoring database, never the PORTUS source database.
BEGIN;
CREATE SCHEMA color_monitor;
REVOKE ALL ON SCHEMA color_monitor FROM PUBLIC;
CREATE TABLE color_monitor.profiles (
 product_id text NOT NULL, revision integer NOT NULL CHECK(revision>0),
 profile jsonb NOT NULL, registered_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 registered_by text NOT NULL DEFAULT session_user, PRIMARY KEY(product_id,revision),
 CHECK(profile->>'productId'=product_id AND (profile->>'revision')::integer=revision)
);
CREATE TABLE color_monitor.snapshots (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, observed_at timestamptz NOT NULL,
 payload jsonb NOT NULL
);
CREATE TABLE color_monitor.predictions (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, snapshot_id bigint NOT NULL REFERENCES color_monitor.snapshots,
 batch_id text NOT NULL, product_id text NOT NULL, revision integer NOT NULL,
 evidence_key text NOT NULL, payload jsonb NOT NULL,
 FOREIGN KEY(product_id,revision) REFERENCES color_monitor.profiles,
 UNIQUE(batch_id,product_id,revision,evidence_key)
);
CREATE TABLE color_monitor.alarms (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, prediction_id bigint NOT NULL UNIQUE REFERENCES color_monitor.predictions,
 batch_id text NOT NULL, product_id text NOT NULL, scheduled_at timestamptz NOT NULL,
 issued_at timestamptz NOT NULL, tolerance_minutes numeric NOT NULL CHECK(tolerance_minutes>=0),
 baseline_reading_id text, baseline_at timestamptz
);
CREATE TABLE color_monitor.attendance (
 alarm_id bigint PRIMARY KEY REFERENCES color_monitor.alarms, reading_id text NOT NULL UNIQUE,
 captured_at timestamptz NOT NULL, detected_at timestamptz NOT NULL,
 delay_seconds numeric NOT NULL, late boolean NOT NULL, evidence jsonb NOT NULL
);
CREATE INDEX predictions_batch ON color_monitor.predictions(batch_id,id DESC);
CREATE INDEX alarms_batch ON color_monitor.alarms(batch_id,id DESC);
REVOKE ALL ON ALL TABLES IN SCHEMA color_monitor FROM PUBLIC;
COMMIT;
-- DBA: grant dedicated service SELECT on profiles and SELECT,INSERT on other tables;
-- grant USAGE on identity sequences; profile registrar gets SELECT,INSERT on profiles only.
-- Neither role should own tables or have UPDATE, DELETE, TRUNCATE or CREATE privileges.
