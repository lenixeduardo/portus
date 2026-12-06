import { readFile } from "node:fs/promises";
import pg from "pg";
import { validateProfile, pairReadings, forecast } from "./engine.mjs";
const configPath=process.argv[2];
if(!configPath || !process.env.PORTUS_DATABASE_URL) throw Error("Provide profile file and PORTUS_DATABASE_URL");
const profiles=JSON.parse(await readFile(configPath,"utf8"));
if(!Array.isArray(profiles))throw Error("Invalid profiles");
const byProduct=new Map();
for(const p of profiles){validateProfile(p);if(byProduct.has(String(p.productId)))throw Error("Multiple active profiles");byProduct.set(String(p.productId),p);}
const client=new pg.Client({connectionString:process.env.PORTUS_DATABASE_URL,connectionTimeoutMillis:5000,statement_timeout:15000,application_name:"portus-color-readonly"});
try{
 await client.connect();
 await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
 const {rows}=await client.query('SELECT * FROM portus_color.open_batch_readings ORDER BY "batchId", "capturedAt", id LIMIT 100001');
 if(rows.length>100000)throw Error("Snapshot exceeds validated processing bound");
 const {rows:[clock]}=await client.query("SELECT transaction_timestamp() AS now");
 await client.query("COMMIT");
 const grouped=new Map();
 for(const r of rows){if(!grouped.has(r.batchId))grouped.set(r.batchId,[]);grouped.get(r.batchId).push(r);}
 const batches=[];
 for(const items of grouped.values()){
  const b=items[0],p=byProduct.get(b.productId);
  if(!p){batches.push({batchId:b.batchId,batchCode:b.batchCode,status:"NO_APPROVED_PROFILE"});continue;}
  try{
   const {pairs,issues,releaseReview}=pairReadings(items.filter(r=>r.id!==null),p);
   batches.push({batchId:b.batchId,batchCode:b.batchCode,productId:b.productId,pairs,issues,forecast:releaseReview?{status:"FINAL_RELEASE_REVIEW",model:"rev03-absorbance",advisoryOnly:true}:forecast(p,pairs,clock.now,b.openedAt)});
  }catch{batches.push({batchId:b.batchId,batchCode:b.batchCode,status:"DATA_REVIEW_REQUIRED"});}
 }
 console.log(JSON.stringify({generatedAt:clock.now,advisoryOnly:true,batches},null,2));
}catch{console.error("Color monitoring unavailable: check central connection, schema and permissions.");process.exitCode=1;}
finally{await client.end().catch(()=>{});}
