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
    const {rows:alarms}=await db.query<ColorAlarm>("SELECT a.id::text,a.batch_id,a.scheduled_at,a.issued_at,t.captured_at,t.delay_seconds,t.late FROM color_monitor.alarms a LEFT JOIN color_monitor.attendance t ON t.alarm_id=a.id WHERE a.issued_at>=now()-interval '7 days' OR t.alarm_id IS NULL ORDER BY a.id DESC LIMIT 5001");
    if(alarms.length>5000)throw Error("Report bound exceeded");
    const {rows:history}=await db.query<ColorHistory>("SELECT batch_id,revision,payload FROM color_monitor.predictions ORDER BY id DESC LIMIT 100");
    const now=Date.now(),attended=alarms.filter(a=>a.captured_at!=null);
    const {rows:[counts]}=await db.query("SELECT count(*) FILTER (WHERE t.alarm_id IS NULL AND now()>a.scheduled_at+a.tolerance_minutes*interval '1 minute')::int AS overdue FROM color_monitor.alarms a LEFT JOIN color_monitor.attendance t ON t.alarm_id=a.id");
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
