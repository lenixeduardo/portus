-- Manual installation in a staging database by an authorized DBA.
-- No grants to existing PORTUS runtime roles; no modification of source tables.
BEGIN;
CREATE SCHEMA IF NOT EXISTS portus_color;
REVOKE ALL ON SCHEMA portus_color FROM PUBLIC;
CREATE VIEW portus_color.open_batch_readings AS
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
COMMIT;
-- DBA: grant USAGE on portus_color and SELECT on this view only to a dedicated login.
-- Never grant write access, source table privileges, or use the production app credential.
