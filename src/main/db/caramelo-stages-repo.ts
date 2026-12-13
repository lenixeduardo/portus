import { centralQuery } from "./central-connection";

import type { CaramelHistory } from "../../shared/ipc";

export interface CarameloStageState {
  caramel?: CaramelHistory;
  current: number;
  finishedAt?: string;
  finalAnalysisRelease?: boolean;
  releasedAt?: string;
  completions: { stage: number; operator: string; at: string }[];
}

export async function getCarameloStageState(batchId: number): Promise<CarameloStageState | null> {
  const state = await centralQuery<{ current_stage: number; finished_at: Date | null; final_analysis_release: boolean; released_at: Date | null }>(
    "SELECT current_stage, finished_at, final_analysis_release, released_at FROM caramelo_batch_stages WHERE batch_id = $1", [batchId]);
  if (!state.rows[0]) return null;
  const result = await centralQuery<{ stage_number: number; operator: string; completed_at: Date }>(
    `SELECT c.stage_number, u.username AS operator, c.completed_at
       FROM caramelo_stage_completions c JOIN users u ON u.id = c.completed_by
      WHERE c.batch_id = $1 ORDER BY c.stage_number`, [batchId]);
  const history = await centralQuery<CaramelHistory>(
    `SELECT total, ended_at AS ended, operator_name AS operator, final_notice AS notice,
       coalesce((SELECT json_agg(json_build_object('pos',pos,'color',color,'at',at_time,'elapsed',elapsed) ORDER BY pos)
         FROM caramel_point WHERE batch_id=$1),'[]') AS points,
       coalesce((SELECT json_agg(json_build_object('pos',pos,'due',due_at,'outcome',outcome) ORDER BY pos)
         FROM caramel_request WHERE batch_id=$1),'[]') AS requests
     FROM caramel_cycle WHERE batch_id=$1`, [batchId]);
  return {
    caramel: history.rows[0],
    current: Number(state.rows[0].current_stage),
    finishedAt: state.rows[0].finished_at?.toISOString(),
    finalAnalysisRelease: state.rows[0].final_analysis_release,
    releasedAt: state.rows[0].released_at?.toISOString(),
    completions: result.rows.map(row => ({ stage: Number(row.stage_number), operator: row.operator, at: row.completed_at.toISOString() }))
  };
}

export async function advanceCarameloStage(batchId: number, userId: number, expectedStage: number): Promise<CarameloStageState> {
  await centralQuery("SELECT portus_advance_caramelo_stage($1, $2, $3)", [batchId, userId, expectedStage]);
  return (await getCarameloStageState(batchId))!;
}

export async function releaseForFinalAnalysis(batchId: number, userId: number): Promise<CarameloStageState> {
  await centralQuery("SELECT portus_release_caramelo_final_analysis($1, $2)", [batchId, userId]);
  return (await getCarameloStageState(batchId))!;
}
