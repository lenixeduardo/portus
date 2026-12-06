import { ipcMain } from "electron";
import { Pool } from "pg";
import { IPC, type ServiceResult } from "../../shared/ipc";
import type { ColorMonitorStatus, ColorAlarm, ColorHistory } from "../../shared/color-monitor-ipc";
import { getCurrentUser } from "../auth/auth-service";
import { requireAuth } from "./middleware";
import { getColorMonitorUrl, colorMonitorError } from "../db/color-monitor-config";
let poolUrl:string|undefined;
let pool:Pool|undefined;
export async function closeColorMonitorPool(){const previous=pool;pool=undefined;poolUrl=undefined;await previous?.end();}
export function registerColorMonitorHandlers(){
 ipcMain.handle(IPC.colorMonitorStatus,requireAuth(async ():Promise<ServiceResult<ColorMonitorStatus>>=>{
  const actor=getCurrentUser();
  if(actor?.role!=="master")return {ok:false,error:"Acesso exclusivo do Master."};
  const url=getColorMonitorUrl();
  if(!url)return {ok:false,error:"Monitoramento de cor não configurado nesta estação. Solicite ao administrador a configuração da conexão exclusiva de leitura."};
  try{
   if(pool && poolUrl!==url) await closeColorMonitorPool();
   pool??=new Pool({connectionString:url,max:2,connectionTimeoutMillis:5000,statement_timeout:10000,options:"-c default_transaction_read_only=on"});
   poolUrl=url;
   const db=await pool.connect();
   try{
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const {rows:[snapshot]}=await db.query("SELECT observed_at,payload FROM color_monitor.snapshots ORDER BY id DESC LIMIT 1");
    const {rows:alarms}=await db.query<ColorAlarm>("SELECT a.id::text,a.batch_id,a.scheduled_at,a.issued_at,t.captured_at,t.delay_seconds,t.late FROM color_monitor.alarms a LEFT JOIN color_monitor.attendance t ON t.alarm_id=a.id WHERE a.issued_at>=now()-interval '7 days' OR t.alarm_id IS NULL ORDER BY a.id DESC LIMIT 5001");
    if(alarms.length>5000)throw Error("Report bound exceeded");
    const {rows:history}=await db.query<ColorHistory>("SELECT batch_id,revision,payload FROM color_monitor.predictions ORDER BY id DESC LIMIT 100");
    const now=Date.now(),attended=alarms.filter(a=>a.captured_at!=null);
    const {rows:[counts]}=await db.query("SELECT count(*) FILTER (WHERE t.alarm_id IS NULL AND now()>a.scheduled_at+a.tolerance_minutes*interval '1 minute')::int AS overdue FROM color_monitor.alarms a LEFT JOIN color_monitor.attendance t ON t.alarm_id=a.id");
    await db.query("COMMIT");
    if(getCurrentUser()?.id!==actor.id||getCurrentUser()?.role!=="master")return {ok:false,error:"Sessão alterada."};
    return {ok:true,data:{snapshot:snapshot??null,alarms,history,stale:!snapshot||now-new Date(snapshot.observed_at).getTime()>60000,indicators:{issued:alarms.length,attended:attended.length,pending:alarms.length-attended.length,overdue:counts.overdue,late:attended.filter(a=>a.late).length,meanDelaySeconds:attended.length?attended.reduce((s,a)=>s+Number(a.delay_seconds),0)/attended.length:null}}};
   }catch(e){await db.query("ROLLBACK").catch(()=>{});throw e}finally{db.release()}
  }catch(error){return {ok:false,error:colorMonitorError(error)}}
 }));
}
