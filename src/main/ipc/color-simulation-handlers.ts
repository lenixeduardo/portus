import { app, ipcMain } from "electron";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { z } from "zod";
import { IPC, type ServiceResult } from "../../shared/ipc";
import type { SimulationResult, ColorDiagnostic } from "../../shared/color-simulation";
import { getCurrentUser } from "../auth/auth-service";
import { withCentralTransaction } from "../db/central-connection";
import { requireAuth } from "./middleware";
const schema=z.object({scenario:z.enum(["normal","late","pending","invalid"]),weight:z.number().positive().max(100000),wavelengthNm:z.number().positive().max(1500),samples:z.array(z.object({minute:z.number().min(0).max(10080),absorbance:z.number().min(0).max(10)}).strict()).min(1).max(50)}).strict();
let busy=false;
function master(){const u=getCurrentUser();if(u?.role!=="master")throw Error("Acesso exclusivo do Master.");return u;}
async function recheck(id:number,db:import("pg").PoolClient){
 if(master().id!==id)throw Error("Sessão alterada.");
 const r=await db.query("SELECT 1 FROM users WHERE id=$1 AND role='master' AND active",[id]);
 if(!r.rowCount||master().id!==id)throw Error("Sessão alterada.");
}
function run(input:unknown):Promise<SimulationResult>{
 const root=app.isPackaged?join(process.resourcesPath,"database","migration-runtime"):app.getAppPath();
 const exe=app.isPackaged?join(root,"node.exe"):process.execPath;
 const script=app.isPackaged?join(root,"color-monitor","simulation-cli.mjs"):join(root,"modules","color-monitor","simulation-cli.mjs");
 return new Promise((resolve,reject)=>{
  // Explicitly omit all database credentials; simulation child cannot write to the operational DB.
  const child=spawn(exe,[script],{windowsHide:true,stdio:["pipe","pipe","ignore"],env:{SystemRoot:process.env.SystemRoot,PATH:process.env.PATH,ELECTRON_RUN_AS_NODE:"1"}});
  let output="",done=false;
  const finish=(error?:Error)=>{if(done)return;done=true;clearTimeout(timer);if(error){child.kill();reject(error);return;}try{const result=JSON.parse(output);if(result.synthetic!==true)throw Error("Invalid simulation");resolve(result)}catch{reject(Error("Resultado inválido da simulação."))}};
  const timer=setTimeout(()=>finish(Error("Tempo limite da simulação.")),10000);
  child.on("error",()=>finish(Error("Runtime de simulação indisponível.")));
  child.stdout.on("data",chunk=>{output+=chunk;if(output.length>1000000)finish(Error("Resultado excedeu limite."));});
  child.stdin.on("error",()=>finish(Error("Falha ao iniciar simulação.")));
  child.on("close",code=>finish(code===0?undefined:Error("Falha no motor de simulação.")));
  child.stdin.end(JSON.stringify({action:"simulate",input}));
 });
}
export function registerColorSimulationHandlers(){
 ipcMain.handle(IPC.colorSimulationRun,requireAuth(async (_event,input:unknown):Promise<ServiceResult<SimulationResult>>=>{
  const actor=master();const parsed=schema.safeParse(input);if(!parsed.success)return {ok:false,error:"Parâmetros inválidos."};
  if(busy)return {ok:false,error:"Simulação em andamento."};
  busy=true;
  try{
   const result=await run(parsed.data);
   await withCentralTransaction(async db=>{await recheck(actor.id,db);await db.query("INSERT INTO color_monitor.simulation_runs(actor_id,payload) VALUES($1,$2)",[actor.id,result]);});
   if(master().id!==actor.id)throw Error("Sessão alterada.");
   return {ok:true,data:result};
  }catch{return {ok:false,error:"Não foi possível executar/salvar a simulação. Confira a migration 037, permissões e runtime."};}finally{busy=false;}
 }));
 ipcMain.handle(IPC.colorSimulationClear,requireAuth(async ():Promise<ServiceResult<true>>=>{
  const actor=master();if(busy)return {ok:false,error:"Simulação em andamento."};
  try{await withCentralTransaction(async db=>{await recheck(actor.id,db);await db.query("DELETE FROM color_monitor.simulation_runs WHERE actor_id=$1",[actor.id]);});return {ok:true,data:true};}
  catch{return {ok:false,error:"Falha ao limpar simulações desta conta."};}
 }));
 ipcMain.handle(IPC.colorSimulationDiagnostic,requireAuth(async ():Promise<ServiceResult<ColorDiagnostic>>=>{
  const actor=master();
  try{return await withCentralTransaction(async db=>{
   await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
   await recheck(actor.id,db);
   const {rows:[r]}=await db.query("SELECT (SELECT count(*)::int FROM (SELECT DISTINCT ON(product_id) profile FROM color_monitor.profiles ORDER BY product_id,revision DESC) p WHERE profile->>'approved'='true') AS profiles,(SELECT max(observed_at) FROM color_monitor.snapshots) AS last_snapshot,(SELECT count(*)::int FROM (SELECT 1 FROM portus_color.open_batch_readings WHERE id IS NOT NULL LIMIT 100001) x) AS source_rows,(SELECT count(*)::int FROM color_monitor.simulation_runs WHERE actor_id=$1) AS runs",[actor.id]);
   if(master().id!==actor.id)throw Error("Sessão alterada.");
   return {ok:true,data:{approvedProfiles:r.profiles,lastSnapshot:r.last_snapshot?new Date(r.last_snapshot).toISOString():null,sourceRows:r.source_rows,simulationRuns:r.runs}};
  });}catch{return {ok:false,error:"Diagnóstico indisponível. Confira migrations 036/037 e grants."};}
 }));
}
