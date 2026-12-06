BEGIN;
CREATE TABLE IF NOT EXISTS color_monitor.simulation_runs (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor_id bigint NOT NULL,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 payload jsonb NOT NULL CHECK(payload->>'synthetic'='true')
);
REVOKE ALL ON color_monitor.simulation_runs FROM PUBLIC;
COMMIT;
