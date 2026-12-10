import {createHash} from "node:crypto";
export const ms=v=>new Date(v).getTime();
export function evidenceKey(batch) {
 const f=batch.forecast;
 return createHash("sha256").update(JSON.stringify([f.model,batch.pairs.map(p=>[p.weightReadingId,p.colorReadingId,p.weight,p.absorbance,p.colorAt]),f.nextAnalysisAt,
 f.status==="LIMIT_REACHED"?"limit":f.status==="REVIEW_REQUIRED"?"review":"regular"])).digest("hex");
}
export function attendance(alarm,pairs,now) {
 const candidates=pairs.filter(p=>String(p.batchId)===String(alarm.batch_id)&&String(p.productId)===String(alarm.product_id)
 &&(alarm.stage_number==null||Number(p.stageNumber)===Number(alarm.stage_number))&&(alarm.wavelength_nm==null||Number(p.wavelengthNm)===Number(alarm.wavelength_nm))
 &&String(p.colorReadingId)!==String(alarm.baseline_reading_id)&&ms(p.colorAt)>ms(alarm.issued_at)
 &&(!alarm.baseline_at||ms(p.colorAt)>ms(alarm.baseline_at))&&ms(p.colorAt)<=ms(now))
 .sort((a,b)=>ms(a.colorAt)-ms(b.colorAt));
 const p=candidates[0];if(!p)return null;
 const delay=(ms(p.colorAt)-ms(alarm.scheduled_at))/1000;
 return {readingId:String(p.colorReadingId),capturedAt:p.colorAt,delaySeconds:delay,late:delay>Number(alarm.tolerance_minutes)*60,evidence:p};
}
export function summarize(alarms,now) {
 const attended=alarms.filter(a=>a.captured_at!=null);
 return {issued:alarms.length,attended:attended.length,pending:alarms.length-attended.length,
 overdue:alarms.filter(a=>!a.captured_at&&ms(now)>ms(a.scheduled_at)+Number(a.tolerance_minutes)*60000).length,
 late:attended.filter(a=>a.late).length,
 meanDelaySeconds:attended.length?attended.reduce((s,a)=>s+Number(a.delay_seconds),0)/attended.length:null};
}
