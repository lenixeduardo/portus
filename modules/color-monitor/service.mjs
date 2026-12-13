import pg from "pg";
import {setTimeout as sleep} from "node:timers/promises";
import {spawn} from "node:child_process";
import {mkdtemp,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {validateProfile} from "./engine.mjs";
import {buildStageReferences} from "./stage-reference.mjs";
import {buildAutomaticProfile} from "./automatic-profile.mjs";
import {attendance,evidenceKey,ms} from "./lifecycle.mjs";
const automaticSources=new Set(["automatic-closed-lots-v1","automatic-captures-v2"]);
const store=process.env.PORTUS_DATABASE_URL;
if(!store)throw Error("PORTUS central database URL required");
const interval=Number(process.env.PORTUS_COLOR_POLL_SECONDS??15);
if(!Number.isInteger(interval)||interval<5||interval>300)throw Error("Invalid polling interval");
const pool=new pg.Pool({connectionString:store,max:2,connectionTimeoutMillis:5000,statement_timeout:20000});
let stopped=false;process.on("SIGTERM",()=>stopped=true);process.on("SIGINT",()=>stopped=true);
async function snapshot(profiles,profileStates,stageReferences) {
 const dir=await mkdtemp(join(tmpdir(),"portus-color-"));
 try{
  const file=join(dir,"profiles.json");await writeFile(file,JSON.stringify({profiles,profileStates,stageReferences}),{mode:0o600});
  return await new Promise((resolve,reject)=>{
   const child=spawn(process.execPath,[fileURLToPath(new URL("./run.mjs",import.meta.url)),file],{stdio:["ignore","pipe","ignore"],env:process.env});
   const chunks=[];let bytes=0;const timer=setTimeout(()=>child.kill(),45000);
   child.stdout.on("data",b=>{bytes+=b.length;if(bytes>64*1024*1024)child.kill();else chunks.push(b)});
   child.on("error",e=>{clearTimeout(timer);reject(e)});
   child.on("close",code=>{clearTimeout(timer);try{if(code!==0)throw Error("Source snapshot failed");resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")))}catch(e){reject(e)}});
  });
 }finally{await rm(dir,{recursive:true,force:true})}
}
async function tick(){
 const started=Date.now();
 const db=await pool.connect();
 try{
  await db.query("BEGIN");
  const {rows:[lock]}=await db.query("SELECT pg_try_advisory_xact_lock(20261204,179) AS acquired");
  if(!lock.acquired){await db.query("ROLLBACK");console.log(JSON.stringify({event:"color_cycle",status:"LOCK_BUSY"}));return}
  const {rows:versions}=await db.query("SELECT DISTINCT ON(product_id) product_id, revision, profile FROM color_monitor.profiles ORDER BY product_id,revision DESC");
  const latest=new Map(versions.map(v=>[String(v.product_id),v]));
  const {rows:historicalRows}=await db.query('SELECT * FROM portus_color.completed_batch_readings ORDER BY "batchId", "capturedAt", id LIMIT 100001');
  const historical=historicalRows.length>100000?[]:historicalRows.filter(r=>r.currentStage==null);
  if(historicalRows.length>100000)console.error("Automatic color reference unavailable: historical source exceeds validated processing bound");
  const eligibleAutomatic=new Set(), referenceDiagnostics={};
  for(const id of new Set(historical.map(r=>String(r.productId)))) {
   const previous=latest.get(id);
   if(previous?.profile?.active===false)continue;
   const diagnostic={};
   const candidate=buildAutomaticProfile(historical,id,Number(previous?.revision??0)+1,new Date().toISOString(),diagnostic);
   referenceDiagnostics[id]=diagnostic;
   if(!candidate)continue;
   eligibleAutomatic.add(id);
   if(previous?.profile?.approved===true&&!automaticSources.has(previous.profile.source))continue;
   if(previous?.profile?.source===candidate.source&&previous.profile.sourceFingerprint===candidate.sourceFingerprint)continue;
   await db.query("INSERT INTO color_monitor.profiles(product_id,revision,profile,registered_by) VALUES($1,$2,$3,$4)",[id,candidate.revision,candidate,"PORTUS automatic capture"]);
   latest.set(id,{product_id:id,revision:candidate.revision,profile:candidate});
  }
  const profiles=[],profileStates={};
  for(const {profile} of latest.values()){const id=String(profile?.productId??"");
   if(profile?.active===false){profileStates[id]="PROFILE_INACTIVE";continue}
   if(automaticSources.has(profile?.source)&&!eligibleAutomatic.has(id)){profileStates[id]="NO_APPROVED_PROFILE";continue}
   if(profile?.approved!==true){profileStates[id]="NO_APPROVED_PROFILE";continue}
   try{validateProfile(profile);profiles.push(profile)}catch{profileStates[id]="INVALID_PROFILE";console.error("Color monitor profile invalid for product",id)}
  }

  const stageReferences=[];
  for(const entry of buildStageReferences(historicalRows.length>100000?[]:historicalRows,new Date().toISOString())){
   if(!entry.profile)continue;
   if(Number(entry.stageNumber)===2)continue; // Scheduled transactionally by caramel_capture.
   const {rows:[previous]}=await db.query("SELECT revision,profile FROM color_monitor.stage_profiles WHERE product_id=$1 AND stage_number=$2 AND wavelength_nm=$3 ORDER BY revision DESC LIMIT 1",[entry.productId,entry.stageNumber,entry.wavelengthNm]);
   const profile=previous?.profile?.sourceFingerprint===entry.profile.sourceFingerprint?previous.profile:{...entry.profile,revision:Number(previous?.revision??0)+1};
   if(profile!==previous?.profile)await db.query("INSERT INTO color_monitor.stage_profiles(product_id,stage_number,wavelength_nm,revision,profile) VALUES($1,$2,$3,$4,$5)",[entry.productId,entry.stageNumber,entry.wavelengthNm,profile.revision,profile]);
   stageReferences.push(profile);
  }
  const report=await snapshot(profiles,profileStates,stageReferences), now=report.generatedAt;
  for(const batch of report.batches){batch.referenceDiagnostic=referenceDiagnostics[String(batch.productId)]??{sourceLimitExceeded:historicalRows.length>100000};}
  for(const batch of report.batches)console.log(JSON.stringify({event:"color_batch",batchId:batch.batchId,batchCode:batch.batchCode,currentStage:batch.currentStage,observationCurves:batch.observationCurves?.map(c=>({stage:c.stage,wavelengthNm:c.wavelengthNm,status:c.status,points:c.points.length})),referenceDiagnostic:batch.referenceDiagnostic,pairs:batch.pairs?.length??0,productId:batch.productId,readings:batch.readings?.length??0,rejected:batch.readingIssues?.length??0,rejectionCodes:batch.readingIssues?.map(x=>x.code)??[],lastAbsorbance:batch.readings?.at(-1)?.absorbance??null,profileState:batch.status??"APPROVED",forecastStatus:batch.forecast?.status??null}));
  const {rows:[snap]}=await db.query("INSERT INTO color_monitor.snapshots(observed_at,payload) VALUES($1,$2) RETURNING id",[now,report]);
  for(const batch of report.batches){
   for(const scoped of batch.stageForecasts??[]){
    const profile=stageReferences.find(p=>String(p.productId)===String(batch.productId)&&p.stageNumber===scoped.stageNumber&&p.wavelengthNm===scoped.wavelengthNm);
    if(!profile)continue;
    const f=scoped.forecast,last=scoped.pairs.at(-1),args=[batch.batchId,batch.productId,scoped.stageNumber,scoped.wavelengthNm];
    const {rows:open}=await db.query("SELECT a.* FROM color_monitor.stage_alarms a LEFT JOIN color_monitor.stage_attendance t ON t.alarm_id=a.id WHERE a.batch_id=$1 AND a.product_id=$2 AND a.stage_number=$3 AND a.wavelength_nm=$4 AND t.alarm_id IS NULL",args);
    let pending=false;
    for(const a of open){
     const result=attendance(a,scoped.pairs,now);
     if(!result){pending=true;continue}
     const inserted=await db.query("INSERT INTO color_monitor.stage_attendance(alarm_id,reading_id,captured_at,detected_at,delay_seconds,late,evidence) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING",[a.id,result.readingId,result.capturedAt,now,result.delaySeconds,result.late,result.evidence]);
     if(!inserted.rowCount)pending=true;
    }
    if(!f.alarmAt||f.status==="FINAL_RELEASE_REVIEW")continue;
    const key=evidenceKey({...batch,pairs:scoped.pairs,forecast:f});
    await db.query("INSERT INTO color_monitor.stage_predictions(snapshot_id,batch_id,product_id,stage_number,wavelength_nm,revision,evidence_key,payload) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING",[snap.id,...args,profile.revision,key,f]);
    if(pending||ms(f.alarmAt)>ms(now))continue;
    await db.query("INSERT INTO color_monitor.stage_alarms(prediction_id,batch_id,product_id,stage_number,wavelength_nm,scheduled_at,issued_at,tolerance_minutes,baseline_reading_id,baseline_at) SELECT id,batch_id,product_id,stage_number,wavelength_nm,$1,$2,$3,$4,$5 FROM color_monitor.stage_predictions WHERE batch_id=$6 AND product_id=$7 AND stage_number=$8 AND wavelength_nm=$9 AND revision=$10 AND evidence_key=$11 ON CONFLICT DO NOTHING",[f.alarmAt,now,profile.lateToleranceMin,last?.colorReadingId??null,last?.colorAt??null,...args,profile.revision,key]);
   }
   if(!batch.forecast)continue;
   const profile=profiles.find(p=>String(p.productId)===String(batch.productId));
   if(!profile)continue;
   const f=batch.forecast,last=batch.pairs.at(-1);
   if(f.status==="FINAL_RELEASE_REVIEW")continue;
   const {rows:[pred]}=f.alarmAt?await db.query("INSERT INTO color_monitor.predictions(snapshot_id,batch_id,product_id,revision,evidence_key,payload) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id",[snap.id,batch.batchId,batch.productId,profile.revision,evidenceKey(batch),f]):{rows:[]};
   const {rows:open}=await db.query("SELECT a.* FROM color_monitor.alarms a LEFT JOIN color_monitor.attendance t ON t.alarm_id=a.id WHERE a.batch_id=$1 AND a.product_id=$2 AND t.alarm_id IS NULL ORDER BY a.id",[batch.batchId,batch.productId]);
   let pending=false;
   for(const a of open){
    const result=attendance(a,batch.pairs,now);
    if(!result){pending=true;continue}
    const inserted=await db.query("INSERT INTO color_monitor.attendance(alarm_id,reading_id,captured_at,detected_at,delay_seconds,late,evidence) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING",[a.id,result.readingId,result.capturedAt,now,result.delaySeconds,result.late,result.evidence]);
    if(!inserted.rowCount)pending=true;
   }
   if(pending||!f.alarmAt||ms(f.alarmAt)>ms(now))continue;
   const prediction=pred??(await db.query("SELECT id FROM color_monitor.predictions WHERE batch_id=$1 AND product_id=$2 AND revision=$3 AND evidence_key=$4",[batch.batchId,batch.productId,profile.revision,evidenceKey(batch)])).rows[0];
   if(prediction)await db.query("INSERT INTO color_monitor.alarms(prediction_id,batch_id,product_id,scheduled_at,issued_at,tolerance_minutes,baseline_reading_id,baseline_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING",[prediction.id,batch.batchId,batch.productId,f.alarmAt,now,profile.lateToleranceMin,last?.colorReadingId??null,last?.colorAt??null]);
  }
  await db.query("COMMIT");
  console.log(JSON.stringify({event:"color_cycle",status:"COMMITTED",durationMs:Date.now()-started,batches:report.batches.length,profiles:profiles.length,historicalRows:historicalRows.length}));
 }catch(e){await db.query("ROLLBACK").catch(()=>{});throw e}finally{db.release()}
}
try{while(!stopped){try{await tick()}catch(e){console.error("Color monitor cycle failed; code="+String(e?.code??"UNKNOWN"))}if(!stopped)await sleep(interval*1000)}}finally{await pool.end()}
