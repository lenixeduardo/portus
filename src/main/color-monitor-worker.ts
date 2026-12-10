import { createInterface } from "node:readline";
import { logWarn, logInfo } from "./logger";
import { app } from "electron";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { getCentralDatabaseUrl } from "./db/central-connection";
let child: ChildProcess | undefined;
let retry: ReturnType<typeof setTimeout> | undefined;
let enabled = false;
export function stopColorMonitorWorker(): void {
  enabled=false;
  if(retry)clearTimeout(retry);
  retry=undefined;
  child?.kill();
}
export function startColorMonitorWorker(): void {
  if(!app.isPackaged || process.platform!=="win32")return;
  enabled=true;
  if(child || retry)return;
  // Once registered, SCM owns the worker even if the service is stopped for maintenance.
  try { execFileSync("sc.exe",["qc","PortusColorMonitor"],{windowsHide:true,stdio:"ignore",timeout:3000});return; } catch(error) { if((error as {status?:number}).status!==1060){logWarn("color-monitor","Não foi possível verificar serviço Windows; worker local não iniciado.");return;} }
  const url=getCentralDatabaseUrl();
  const root=join(process.resourcesPath,"database","migration-runtime");
  const node=join(root,"node.exe"), script=join(root,"color-monitor","service.mjs");
  if(!url || !existsSync(node) || !existsSync(script)) {
    logWarn("color-monitor","Runtime ou banco central indisponível.");
    return;
  }
  const current=spawn(node,[script],{env:{...process.env,PORTUS_DATABASE_URL:url},stdio:["ignore","pipe","pipe"],windowsHide:true});
  child=current;
  if(current.stdout)createInterface({input:current.stdout}).on("line",line=>{if(line.startsWith("{")){try{const event=JSON.parse(line);if(["color_batch","color_cycle","color_reference"].includes(event.event))logInfo("color-monitor",JSON.stringify(event));}catch{logWarn("color-monitor","Evento de diagnóstico inválido.");}}else if(line==="Color monitor snapshot committed")logInfo("color-monitor",line);});
  if(current.stderr)createInterface({input:current.stderr}).on("line",line=>{logWarn("color-monitor",line.replace(/(?:postgres(?:ql)?:\/\/)[^\s]+/gi,"[conexão omitida]").slice(0,1000));});
  const restart=()=>{
    if(child!==current)return;
    child=undefined;
    if(enabled){retry=setTimeout(()=>{retry=undefined;startColorMonitorWorker()},15000);retry.unref();}
  };
  current.once("error",restart);
  current.once("close",restart);
}
