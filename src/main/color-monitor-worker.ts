import { app } from "electron";
import { spawn, type ChildProcess } from "node:child_process";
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
  const url=getCentralDatabaseUrl();
  const root=join(process.resourcesPath,"database","migration-runtime");
  const node=join(root,"node.exe"), script=join(root,"color-monitor","service.mjs");
  if(!url || !existsSync(node) || !existsSync(script)) {
    console.error("[color-monitor] runtime ou banco central indisponível");
    return;
  }
  const current=spawn(node,[script],{env:{...process.env,PORTUS_DATABASE_URL:url},stdio:"ignore",windowsHide:true});
  child=current;
  const restart=()=>{
    if(child!==current)return;
    child=undefined;
    if(enabled){retry=setTimeout(()=>{retry=undefined;startColorMonitorWorker()},15000);retry.unref();}
  };
  current.once("error",restart);
  current.once("close",restart);
}
