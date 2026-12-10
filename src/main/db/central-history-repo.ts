import type { BatchAuditEvent, BatchHistory, BatchWithProduct, CaptureSessionRecord, ReadingRecord } from "../../shared/ipc";
import { centralQuery } from "./central-connection";
import { assertCentralReadAccess, toCentralTimestamp } from "./central-batches-repo";
import { getCarameloStageState } from "./caramelo-stages-repo";

interface HistoryRow {
  session_id: number;
  session_started_at: string | Date;
  session_ended_at: string | Date | null;
  session_timeout_seconds: number;
  session_status: "active" | "completed" | "cancelled";
  reading_id: number | null;
  caramelo_stage_number: number | null;
  wavelength_nm: number | null;
  value_raw: string | null;
  value_parsed: string | null;
  captured_at: string | Date | null;
  equipment_id: number | null;
  equipment_name: string | null;
  operator_name: string | null;
  operator_login: string | null;
  sector_code: "PRODUCTION" | "LABORATORY" | null;
  station_code: string | null;
  station_name: string | null;
}

export async function getCentralBatchHistory(
  batchId: number,
  username: string,
  sectorCode: "PRODUCTION" | "LABORATORY"
): Promise<BatchHistory | null> {
  await assertCentralReadAccess(username, sectorCode);
  const batchResult = await centralQuery<BatchWithProduct & {
    openedAt: string | Date;
    closedAt?: string | Date | null;
    completedAt?: string | Date | null;
  }>(
    `SELECT b.id, b.product_id AS "productId", p.name AS "productName", b.code, b.status,
            b.opened_at AS "openedAt", b.closed_at AS "closedAt",
            b.closed_by AS "closedBy", b.created_by AS "createdBy",
            b.stage, b.production_closed AS "productionClosed",
            b.laboratory_closed AS "laboratoryClosed",
            b.completed AS "completed", b.completed_at AS "completedAt", b.completed_by AS "completedBy",
            COALESCE(u.username, 'Usuário excluído') AS "operatorName",
            (SELECT COUNT(*) FROM readings r0 WHERE r0.batch_id = b.id) AS "readingsCount"
       FROM batches b
       JOIN products p ON p.id = b.product_id
       LEFT JOIN users u ON u.id = b.created_by
      WHERE b.id = $1`,
    [batchId]
  );
  const batchRow = batchResult.rows[0];
  if (!batchRow) return null;
  const batch: BatchWithProduct = {
    ...batchRow,
    createdBy: batchRow.createdBy == null ? undefined : Number(batchRow.createdBy),
    openedAt: toCentralTimestamp(batchRow.openedAt),
    closedAt: batchRow.closedAt ? toCentralTimestamp(batchRow.closedAt) : undefined,
    completedAt: batchRow.completedAt ? toCentralTimestamp(batchRow.completedAt) : undefined,
    readingsCount: Number(batchRow.readingsCount)
  };

  const rows = await centralQuery<HistoryRow>(
    `SELECT cs.id AS session_id, cs.started_at AS session_started_at,
            cs.ended_at AS session_ended_at, cs.timeout_seconds AS session_timeout_seconds,
            cs.status AS session_status,
            COALESCE(cu.display_name, cu.username) AS operator_name,
            cu.username AS operator_login,
            s.code AS sector_code, st.code AS station_code, st.name AS station_name,
            r.id AS reading_id, r.value_raw, r.caramelo_stage_number,
            CASE WHEN cs.wavelength_equipment_id = r.equipment_id THEN cs.wavelength_nm END AS wavelength_nm,
            r.value_parsed, r.captured_at, e.id AS equipment_id,
            COALESCE(NULLIF(trim(profile.config->>'name'), ''), e.name) AS equipment_name
       FROM capture_sessions cs
       LEFT JOIN users cu ON cu.id = cs.user_id
       LEFT JOIN sectors s ON s.id = cs.sector_id
       LEFT JOIN stations st ON st.id = cs.station_id
       LEFT JOIN readings r ON r.capture_session_id = cs.id
       LEFT JOIN equipments e ON e.id = r.equipment_id
       LEFT JOIN LATERAL (
         SELECT config FROM portus_station_equipment_profiles
          WHERE equipment_id = e.id AND station_code = st.code
          ORDER BY updated_at DESC LIMIT 1
       ) profile ON TRUE
      WHERE cs.batch_id = $1
      ORDER BY cs.started_at ASC, r.captured_at ASC`,
    [batchId]
  );

  const sessions = new Map<number, CaptureSessionRecord>();
  for (const row of rows.rows) {
    if (!sessions.has(row.session_id)) {
      sessions.set(row.session_id, {
        id: row.session_id,
        startedAt: toCentralTimestamp(row.session_started_at),
        endedAt: row.session_ended_at ? toCentralTimestamp(row.session_ended_at) : undefined,
        timeoutSeconds: row.session_timeout_seconds,
        status: row.session_status,
        operatorName: row.operator_name ?? undefined,
        operatorLogin: row.operator_login ?? undefined,
        sectorCode: row.sector_code ?? undefined,
        stationCode: row.station_code ?? undefined,
        stationName: row.station_name ?? undefined,
        readings: []
      });
    }
    if (row.reading_id !== null) {
      const reading: ReadingRecord = {
        carameloStageNumber: row.caramelo_stage_number ?? undefined,
        id: row.reading_id,
        equipmentId: row.equipment_id ?? 0,
        equipmentName: row.equipment_name ?? "—",
        // O modelo central não possui slot físico da estação. Não inventamos
        // "slot 1" para todas as leituras; a interface exibe "—" nesse caso.
        slotIndex: -1,
        wavelengthNm: row.wavelength_nm ?? undefined,
        valueRaw: row.value_raw ?? "",
        valueParsed: row.value_parsed ?? undefined,
        capturedAt: toCentralTimestamp(row.captured_at)
      };
      sessions.get(row.session_id)!.readings.push(reading);
    }
  }
  const auditResult = await centralQuery<{
    id: number;
    action: string;
    created_at: string | Date;
    actor_name: string | null;
    actor_login: string | null;
    sector_code: "PRODUCTION" | "LABORATORY" | null;
    station_code: string | null;
  }>(
    `SELECT bh.id, bh.action, bh.created_at,
            COALESCE(u.display_name, u.username) AS actor_name,
            u.username AS actor_login,
            s.code AS sector_code,
            (SELECT al.station_code FROM portus_audit_log al
              WHERE al.resource_type = 'batch'
                AND al.resource_id = bh.batch_id::text
                AND al.actor_user_id = bh.user_id
                AND al.action = bh.action
                AND al.created_at BETWEEN bh.created_at - INTERVAL '5 seconds'
                                      AND bh.created_at + INTERVAL '2 minutes'
              ORDER BY ABS(EXTRACT(EPOCH FROM (al.created_at - bh.created_at)))
              LIMIT 1) AS station_code
       FROM batch_history bh
       LEFT JOIN users u ON u.id = bh.user_id
       LEFT JOIN sectors s ON s.id = bh.sector_id
      WHERE bh.batch_id = $1
      ORDER BY bh.created_at ASC, bh.id ASC`,
    [batchId]
  );

  const auditEvents: BatchAuditEvent[] = auditResult.rows.map((row) => ({
    id: row.id,
    action: row.action,
    timestamp: toCentralTimestamp(row.created_at),
    actorName: row.actor_name ?? undefined,
    actorLogin: row.actor_login ?? undefined,
    sectorCode: row.sector_code ?? undefined,
    stationCode: row.station_code ?? undefined
  }));

  const carameloStages = await getCarameloStageState(batchId);
  return { batch, sessions: Array.from(sessions.values()), auditEvents,
    carameloStages: carameloStages ?? undefined };
}
