import pg from "pg";
import {readFile} from "node:fs/promises";
import {validateProfile} from "./engine.mjs";
const url=process.env.PORTUS_DATABASE_URL;
if(!url||!process.argv[2])throw Error("Authorized DBA connection to PORTUS and profile file required");
const p=JSON.parse(await readFile(process.argv[2],"utf8"));
if(!p||typeof p.approved!=="boolean")throw Error("Explicit approval status required");
validateProfile({...p,approved:true});
const db=new pg.Client({connectionString:url,connectionTimeoutMillis:5000,statement_timeout:10000});
try{await db.connect();await db.query("BEGIN");await db.query("SELECT pg_advisory_xact_lock(20261204,179)");
 const {rows:[r]}=await db.query("SELECT max(revision) AS revision FROM color_monitor.profiles WHERE product_id=$1",[String(p.productId)]);
 if(p.revision!==Number(r.revision??0)+1)throw Error("Revision must be sequential");
 await db.query("INSERT INTO color_monitor.profiles(product_id,revision,profile) VALUES($1,$2,$3)",[String(p.productId),p.revision,{...p,productId:String(p.productId)}]);await db.query("COMMIT");console.log("Profile revision registered");
}catch(e){await db.query("ROLLBACK").catch(()=>{});throw e}finally{await db.end()}
