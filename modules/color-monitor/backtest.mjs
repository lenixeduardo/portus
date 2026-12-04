import {readFile} from "node:fs/promises";
import {validateProfile,pairReadings,forecast} from "./engine.mjs";
import {ms} from "./lifecycle.mjs";
const data=JSON.parse(await readFile(process.argv[2],"utf8"));
if(!["real","synthetic"].includes(data.kind)||!data.provenance||!Array.isArray(data.batches)||!Array.isArray(data.profiles))throw Error("Dataset provenance, profiles and batches required");
const profiles=new Map(data.profiles.map(p=>[String(p.productId),validateProfile(p)]));
const results=[];const seen=new Set();
for(const b of data.batches){
 if(seen.has(String(b.batchId)))throw Error("Duplicate lot");seen.add(String(b.batchId));
 const p=profiles.get(String(b.productId));if(!p)continue;
 if(!Array.isArray(b.rows)||b.rows.some(r=>String(r.batchId)!==String(b.batchId)||String(r.productId)!==String(b.productId)))throw Error("Mixed lot");
 const {pairs,issues}=pairReadings(b.rows,p);pairs.sort((a,b)=>ms(a.colorAt)-ms(b.colorAt));
 for(let i=1;i<pairs.length;i++){
  const history=pairs.slice(0,i),last=history.at(-1),next=pairs[i];
  const f=forecast(p,history,last.colorAt,b.openedAt);
  const minutes=(ms(next.colorAt)-ms(last.colorAt))/60000;
  const estimate=f.observedRate==null?null:last.absorbance+f.observedRate*minutes;
  results.push({batchId:b.batchId,productId:b.productId,revision:p.revision,from:last.colorAt,to:next.colorAt,
   absoluteError:estimate===null?null:Math.abs(estimate-next.absorbance),
   nextAnalysisLate:ms(next.colorAt)>ms(f.nextAnalysisAt),maximumExceeded:next.absorbance>=p.finalMax,
   alarmBeforeObservedMaximum:next.absorbance>=p.finalMax?ms(f.alarmAt)<ms(next.colorAt):null,issues:issues.length});
 }
}
const scored=results.filter(r=>r.absoluteError!==null);
console.log(JSON.stringify({kind:data.kind,provenance:data.provenance,lotCount:seen.size,forecastCount:results.length,scoredCount:scored.length,
 mae:scored.length?scored.reduce((s,r)=>s+r.absoluteError,0)/scored.length:null,
 rmse:scored.length?Math.sqrt(scored.reduce((s,r)=>s+r.absoluteError**2,0)/scored.length):null,
 results,industrialApproval:false},null,2));
