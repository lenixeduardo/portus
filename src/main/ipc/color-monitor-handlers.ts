import { registerColorSimulationHandlers } from "./color-simulation-handlers";
import { ipcMain } from "electron";
import { withCentralTransaction } from "../db/central-connection";
import { canAccessColorMonitor } from "../../shared/color-monitor-permissions";
import { IPC, type ServiceResult } from "../../shared/ipc";
import type { ColorMonitorStatus, ColorAlarm, ColorHistory } from "../../shared/color-monitor-ipc";
import { getCurrentUser } from "../auth/auth-service";
import { requireAuth } from "./middleware";
export async function closeColorMonitorPool() { /* central pool is closed by application lifecycle */ }
export function registerColorMonitorHandlers(){
 registerColorSimulationHandlers();
 ipcMain.handle(IPC.colorMonitorStatus,requireAuth(async ():Promise<ServiceResult<ColorMonitorStatus>>=>{
  const actor=getCurrentUser();
  if(!actor || !canAccessColorMonitor(actor))return {ok:false,error:"Acesso permitido a Master, Supervisor e usuários autorizados da produção."};
  try {
   return await withCentralTransaction(async db => {
    await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const {rows:[snapshot]}=await db.query("SELECT observed_at,payload FROM color_monitor.snapshots ORDER BY id DESC LIMIT 1");
    const {rows:alarms}=await db.query<ColorAlarm>("SELECT * FROM (SELECT 'global-'||a.id AS id,a.batch_id,a.scheduled_at,a.issued_at,t.captured_at,t.delay_seconds,t.late,NULL::smallint AS stage_number,NULL::numeric AS wavelength_nm FROM color_monitor.alarms a LEFT JOIN color_monitor.attendance t ON t.alarm_id=a.id UNION ALL SELECT 'stage-'||a.id,a.batch_id,a.scheduled_at,a.issued_at,t.captured_at,t.delay_seconds,t.late,a.stage_number,a.wavelength_nm FROM color_monitor.stage_alarms a LEFT JOIN color_monitor.stage_attendance t ON t.alarm_id=a.id) q WHERE issued_at>=now()-interval '7 days' OR captured_at IS NULL ORDER BY issued_at DESC LIMIT 5001");
    if(alarms.length>5000)throw Error("Report bound exceeded");
    const {rows:history}=await db.query<ColorHistory>("SELECT batch_id,revision,payload,stage_number,wavelength_nm FROM (SELECT p.batch_id,p.revision,p.payload,NULL::smallint AS stage_number,NULL::numeric AS wavelength_nm,s.observed_at FROM color_monitor.predictions p JOIN color_monitor.snapshots s ON s.id=p.snapshot_id UNION ALL SELECT p.batch_id,p.revision,p.payload,p.stage_number,p.wavelength_nm,s.observed_at FROM color_monitor.stage_predictions p JOIN color_monitor.snapshots s ON s.id=p.snapshot_id) q ORDER BY observed_at DESC LIMIT 100");
    const now=Date.now(),attended=alarms.filter(a=>a.captured_at!=null);
    const {rows:[counts]}=await db.query("SELECT count(*)::int AS overdue FROM (SELECT a.scheduled_at,a.tolerance_minutes FROM color_monitor.alarms a LEFT JOIN color_monitor.attendance t ON t.alarm_id=a.id WHERE t.alarm_id IS NULL UNION ALL SELECT a.scheduled_at,a.tolerance_minutes FROM color_monitor.stage_alarms a LEFT JOIN color_monitor.stage_attendance t ON t.alarm_id=a.id JOIN public.caramelo_batch_stages st ON st.batch_id::text=a.batch_id AND st.current_stage=a.stage_number AND st.finished_at IS NULL WHERE t.alarm_id IS NULL) q WHERE now()>scheduled_at+tolerance_minutes*interval '1 minute'");
    if(getCurrentUser()?.id!==actor.id||!canAccessColorMonitor(getCurrentUser()))return {ok:false,error:"Sessão alterada."};
    return {ok:true,data:{snapshot:snapshot??null,alarms,history,stale:!snapshot||now-new Date(snapshot.observed_at).getTime()>60000,indicators:{issued:alarms.length,attended:attended.length,pending:alarms.length-attended.length,overdue:counts.overdue,late:attended.filter(a=>a.late).length,meanDelaySeconds:attended.length?attended.reduce((s,a)=>s+Number(a.delay_seconds),0)/attended.length:null}}};
   });
  } catch(error) {
   const code=(error as {code?:string})?.code;
   if(["42P01","3F000","42703","42501"].includes(code??""))return {ok:false,error:"Estrutura ou permissões do monitoramento pendentes. Aplique a migration 036 no banco central do PORTUS."};
   return {ok:false,error:"Monitoramento indisponível no banco central do PORTUS."};
  }
 }));
}
