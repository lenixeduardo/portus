import { app, BrowserWindow, Menu, Tray, Notification, shell } from "electron";
import { getCurrentUser } from "./auth/auth-service";
import { centralQuery } from "./db/central-connection";
import { canAccessColorMonitor } from "../shared/color-monitor-permissions";
import { IPC } from "../shared/ipc";
import { isActive } from "./serial/capture-service";
import { logWarn } from "./logger";
import { isUpdateGateOpen } from "./update-gate";
let tray:Tray|undefined, timer:ReturnType<typeof setInterval>|undefined, quitting=false, busy=false, muted=false;
let session:object|null=null;
const seen=new Set<string>();
const notices=new Map<string,Notification>();
function clear(){for(const n of notices.values())n.close();notices.clear();seen.clear();}
export function attachColorStandby(win:BrowserWindow,icon:string){
 if(process.platform!=="win32"||!app.isPackaged)return;
 const show=()=>{if(win.isDestroyed())return;if(win.isMinimized())win.restore();win.show();win.focus();};
 const menu=()=>Menu.buildFromTemplate([
  {label:"Abrir PORTUS",click:show},
  {label:"Silenciar alarmes nesta sessão",type:"checkbox",checked:muted,click:item=>{muted=item.checked;}},
  {label:"Sair completamente",click:()=>{if(isActive()){show();return;}app.quit();}}
 ]);
 tray=new Tray(icon);tray.setToolTip("PORTUS — monitoramento em stand-by");tray.setContextMenu(menu());tray.on("double-click",show);
 win.on("close",event=>{if(!quitting){event.preventDefault();win.hide();}});
 async function poll(){
  if(busy||quitting)return;
  busy=true;
  try{
   const user=getCurrentUser();
   if(user!==session){clear();session=user;muted=false;tray?.setContextMenu(menu());}
   if(!user||!canAccessColorMonitor(user)||!isUpdateGateOpen())return;
   const result=await centralQuery<{id:string}>(`SELECT a.id::text FROM color_monitor.alarms a
    WHERE NOT EXISTS(SELECT 1 FROM color_monitor.attendance t WHERE t.alarm_id=a.id)
    AND EXISTS(SELECT 1 FROM public.users u WHERE u.id=$1 AND u.active AND u.role=$2 AND u.sector_code=$3)
    ORDER BY a.id DESC LIMIT 200`,[user.id,user.role,user.sectorCode]);
   if(getCurrentUser()!==user||quitting||!isUpdateGateOpen()){clear();return;}
   const ids=new Set(result.rows.map(x=>x.id));
   for(const id of seen)if(!ids.has(id)){seen.delete(id);notices.get(id)?.close();notices.delete(id);}
   if(muted)return;
   const fresh=result.rows.filter(x=>!seen.has(x.id));
   if(!fresh.length)return;
   if(!Notification.isSupported()){tray?.setToolTip("PORTUS — alarmes pendentes");return;}
   // Generic notification avoids exposing operational details on the lock screen.
   const n=new Notification({title:"PORTUS — Monitoramento de Cor",body:fresh.length+" análise(s) de cor pendente(s). Abra o PORTUS para consultar.",silent:false});
   n.on("click",()=>{show();if(getCurrentUser()===user)win.webContents.send(IPC.colorMonitorOpen);});
   n.on("failed",()=>{for(const x of fresh)seen.delete(x.id);logWarn("color-standby","Notificação Windows indisponível.");});
   n.on("close",()=>{for(const x of fresh)notices.delete(x.id);});
   for(const x of fresh){seen.add(x.id);notices.set(x.id,n);}
   n.show();tray?.setToolTip("PORTUS — alarmes pendentes");
  }catch{logWarn("color-standby","Consulta de alarmes indisponível.");}finally{busy=false;}
 }
 timer=setInterval(()=>void poll(),10000);timer.unref();void poll();
}
export function stopColorStandby(){quitting=true;if(timer)clearInterval(timer);clear();tray?.destroy();tray=undefined;}
