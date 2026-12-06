// Explicit DBA operation. Existing login roles must be provisioned separately.
import pg from "pg";
import { readFile } from "node:fs/promises";
const env=process.env;
const source=env.PORTUS_COLOR_SOURCE_ADMIN_URL, store=env.PORTUS_COLOR_STORE_ADMIN_URL;
const roles=["PORTUS_COLOR_SOURCE_ROLE","PORTUS_COLOR_SERVICE_ROLE","PORTUS_COLOR_READER_ROLE","PORTUS_COLOR_REGISTRAR_ROLE"].map(k=>env[k]);
if(!source||!store||roles.some(r=>!r||!/^portus_color_[a-z0-9_]+$/.test(r))||new Set(roles).size!==4) throw Error("Supply separate admin URLs and four existing dedicated portus_color_* roles");
const [sourceRole,serviceRole,readerRole,registrarRole]=roles.map(r=>'"'+r+'"');
const a=new pg.Client({connectionString:source}), b=new pg.Client({connectionString:store});
try {
 await a.connect(); await b.connect();
 const sa=(await a.query("SELECT current_database() AS db")).rows[0].db;
 const sb=(await b.query("SELECT current_database() AS db")).rows[0].db;
 if(sa===sb)throw Error("Source and store database names must differ");
 for(const [c,list] of [[a,[roles[0]]],[b,roles.slice(1)]]){
  for(const role of list){
   const {rows}=await c.query("SELECT rolcanlogin,rolsuper,rolcreaterole,rolcreatedb,rolreplication,rolbypassrls FROM pg_roles WHERE rolname=$1",[role]);
   const r=rows[0]; if(!r?.rolcanlogin||r.rolsuper||r.rolcreaterole||r.rolcreatedb||r.rolreplication||r.rolbypassrls) throw Error("Dedicated role missing or privileged");
  }
 }
 const sourceExists=(await a.query("SELECT to_regclass('portus_color.open_batch_readings') AS obj")).rows[0].obj;
 if(!sourceExists)await a.query(await readFile(new URL("./source-view.sql",import.meta.url),"utf8"));
 const storeExists=(await b.query("SELECT to_regnamespace('color_monitor') AS obj")).rows[0].obj;
 if(!storeExists)await b.query(await readFile(new URL("./store.sql",import.meta.url),"utf8"));
 await a.query("BEGIN");
 await a.query("GRANT USAGE ON SCHEMA portus_color TO "+sourceRole);
 await a.query("GRANT SELECT ON portus_color.open_batch_readings TO "+sourceRole);
 await a.query("COMMIT");
 await b.query("BEGIN");
 await b.query("GRANT USAGE ON SCHEMA color_monitor TO "+[serviceRole,readerRole,registrarRole].join(","));
 await b.query("GRANT SELECT ON color_monitor.profiles TO "+serviceRole+","+registrarRole);
 await b.query("GRANT INSERT ON color_monitor.profiles TO "+registrarRole);
 await b.query("GRANT SELECT,INSERT ON color_monitor.snapshots,color_monitor.predictions,color_monitor.alarms,color_monitor.attendance TO "+serviceRole);
 await b.query("GRANT USAGE ON ALL SEQUENCES IN SCHEMA color_monitor TO "+serviceRole);
 await b.query("GRANT SELECT ON color_monitor.snapshots,color_monitor.predictions,color_monitor.alarms,color_monitor.attendance TO "+readerRole);
 await b.query("COMMIT");
 console.log("Color monitoring schema and grants provisioned; verify role isolation and register approved profiles before starting service.");
} catch {
 console.error("Provisioning failed. DBA must inspect source/store schema and grants before retrying; no credentials logged.");
 process.exitCode=1;
} finally {await Promise.allSettled([a.end(),b.end()]);}
