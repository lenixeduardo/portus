import http from "node:http";
import pg from "pg";
import {timingSafeEqual} from "node:crypto";
import {readFile} from "node:fs/promises";
import {summarize} from "./lifecycle.mjs";
const url=process.env.PORTUS_COLOR_DASHBOARD_URL, token=process.env.PORTUS_COLOR_DASHBOARD_TOKEN;
if(!url||!token||token.length<24)throw Error("Read-only dashboard URL and strong token required");
const pool=new pg.Pool({connectionString:url,max:3,connectionTimeoutMillis:5000,statement_timeout:10000});
const html=await readFile(new URL("./dashboard.html",import.meta.url));
const expected=Buffer.from("Basic "+Buffer.from("monitor:"+token).toString("base64"));
const port=Number(process.env.PORTUS_COLOR_DASHBOARD_PORT??8787);
const server=http.createServer(async(req,res)=>{
 res.setHeader("Cache-Control","no-store");res.setHeader("X-Content-Type-Options","nosniff");res.setHeader("Content-Security-Policy","default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'");
 if(req.headers.host!==("127.0.0.1:"+port)){res.writeHead(403).end();return}
 const supplied=Buffer.from(req.headers.authorization??"");
 if(supplied.length!==expected.length||!timingSafeEqual(supplied,expected)){res.writeHead(401,{"WWW-Authenticate":'Basic realm="PORTUS Color Monitor"'}).end();return}
 if(req.method!=="GET"){res.writeHead(405).end();return}
 if(req.url==="/"){res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"}).end(html);return}
 if(req.url!=="/api/status"){res.writeHead(404).end();return}
 try{
  const {rows:[snapshot]}=await pool.query("SELECT observed_at,payload FROM color_monitor.snapshots ORDER BY id DESC LIMIT 1");
  const {rows:alarms}=await pool.query("SELECT a.*,t.captured_at,t.delay_seconds,t.late FROM color_monitor.alarms a LEFT JOIN color_monitor.attendance t ON t.alarm_id=a.id WHERE a.issued_at>=now()-interval '7 days' OR t.alarm_id IS NULL ORDER BY a.id DESC LIMIT 5001");
  if(alarms.length>5000)throw Error("Report bound exceeded");
  const now=new Date();
  const {rows:history}=await pool.query("SELECT batch_id,product_id,revision,payload FROM color_monitor.predictions ORDER BY id DESC LIMIT 100");
  res.writeHead(200,{"Content-Type":"application/json"}).end(JSON.stringify({snapshot,alarms,history,indicators:summarize(alarms,now),stale:!snapshot||now-new Date(snapshot.observed_at)>60000}));
 }catch{res.writeHead(503,{"Content-Type":"application/json"}).end('{"error":"Dados indisponíveis"}')}
});
server.listen(port,"127.0.0.1");for(const sig of ["SIGINT","SIGTERM"])process.on(sig,()=>server.close(()=>void pool.end()));
