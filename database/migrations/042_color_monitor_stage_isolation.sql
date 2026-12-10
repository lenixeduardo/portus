BEGIN;
CREATE OR REPLACE VIEW portus_color.open_batch_readings AS
SELECT b.id::text AS "batchId", b.product_id::text AS "productId", b.code AS "batchCode",
       b.opened_at AS "openedAt", r.id::text AS id, r.equipment_id::text AS "equipmentId",
       cs.id::text AS "sessionId", cs.status AS "sessionStatus", cs.station_id::text AS "stationId",
       s.code AS sector, cs.user_id::text AS "operatorId", r.value_parsed AS value,
       r.parse_failure_reason AS "parseError", r.captured_at AS "capturedAt",
       CASE WHEN cs.wavelength_equipment_id = r.equipment_id THEN cs.wavelength_nm END AS "wavelengthNm",
       r.value_raw AS "valueRaw", e.name AS "equipmentName",
       cs.wavelength_equipment_id::text AS "wavelengthEquipmentId",
       r.caramelo_stage_number AS "stageNumber", st.current_stage AS "currentStage", st.finished_at AS "stagesFinishedAt"
FROM public.batches b
LEFT JOIN public.caramelo_batch_stages st ON st.batch_id=b.id
LEFT JOIN public.capture_sessions cs ON cs.batch_id=b.id AND cs.status='completed'
 AND cs.sector_id IN (SELECT id FROM public.sectors WHERE code IN ('PRODUCTION','LABORATORY'))
LEFT JOIN public.sectors s ON s.id=cs.sector_id
LEFT JOIN public.readings r ON r.capture_session_id=cs.id AND r.batch_id=b.id
LEFT JOIN public.equipments e ON e.id=r.equipment_id
WHERE b.status='open' AND NOT b.production_closed;
REVOKE ALL ON portus_color.open_batch_readings FROM PUBLIC;
CREATE OR REPLACE VIEW portus_color.completed_batch_readings AS
SELECT b.id::text AS "batchId", b.product_id::text AS "productId", p.name AS "productCode",
       b.status AS "batchStatus", b.completed AS completed,
       b.production_closed AS "productionClosed", b.laboratory_closed AS "laboratoryClosed",
       b.closed_source AS "closedSource",
       r.id::text AS id, r.equipment_id::text AS "equipmentId",
       cs.id::text AS "sessionId", cs.status AS "sessionStatus", cs.station_id::text AS "stationId",
       s.code AS sector, cs.user_id::text AS "operatorId", r.value_parsed AS value,
       r.parse_failure_reason AS "parseError", r.captured_at AS "capturedAt",
       CASE WHEN cs.wavelength_equipment_id = r.equipment_id THEN cs.wavelength_nm END AS "wavelengthNm",
       cs.wavelength_equipment_id::text AS "wavelengthEquipmentId",
       r.caramelo_stage_number AS "stageNumber", st.current_stage AS "currentStage"
FROM public.batches b
JOIN public.products p ON p.id=b.product_id
LEFT JOIN public.caramelo_batch_stages st ON st.batch_id=b.id
JOIN public.capture_sessions cs ON cs.batch_id=b.id AND cs.status='completed'
JOIN public.sectors s ON s.id=cs.sector_id AND s.code='PRODUCTION'
JOIN public.readings r ON r.capture_session_id=cs.id AND r.batch_id=b.id
WHERE NOT EXISTS (
    SELECT 1 FROM public.batch_history h WHERE h.batch_id=b.id
    AND h.action IN ('ADMIN_BATCH_CLOSED','MASTER_BATCH_CLOSED','BATCH_REOPENED','BATCH_REOPENED_BY_MASTER','BATCH_REOPENED_BY_ADMIN')
  );
REVOKE ALL ON portus_color.completed_batch_readings FROM PUBLIC;
COMMIT;
