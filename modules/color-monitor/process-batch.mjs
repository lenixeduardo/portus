import {pairReadings,forecast} from "./engine.mjs";
import {observations} from "./observations.mjs";

export function processBatch(items,profile,now,profileState="NO_APPROVED_PROFILE"){
 const b=items[0];
 const staged=b.currentStage!=null;
 const current=staged?items.filter(r=>Number(r.stageNumber)===Number(b.currentStage)):items;
 const {readings,issues:readingIssues}=observations(current);
 const observationCurves=buildObservationCurves(items,staged);
 const base={batchId:b.batchId,batchCode:b.batchCode,productId:b.productId,readings,readingIssues,observationCurves,currentStage:b.currentStage??null,stagesFinishedAt:b.stagesFinishedAt??null};
 if(staged)return {...base,status:"STAGE_REFERENCE_REQUIRED"};
 if(!profile)return {...base,status:profileState};
 try{
  const {pairs,issues,releaseReview}=pairReadings(items.filter(r=>r.id!==null),profile);
  return {...base,pairs,issues,forecast:releaseReview?{status:"FINAL_RELEASE_REVIEW",model:"rev03-absorbance",advisoryOnly:true}:forecast(profile,pairs,now,b.openedAt)};
 }catch{return {...base,status:"DATA_REVIEW_REQUIRED"}}
}

// Only caramelization groups different wavelengths in one stage.
export function buildObservationCurves(items,staged){
 const groups=new Map();
 for(const row of items){const stage=staged?(row.stageNumber??null):null;const key=String(stage);if(!groups.has(key))groups.set(key,{stage,rows:[]});groups.get(key).rows.push(row);}
 return [...groups.values()].flatMap(({stage,rows})=>{
  const {readings}=observations(rows), waves=new Map();
  if(Number(stage)===2)return readings.length?[{stage,wavelengthNm:null,points:readings,status:readings.length>=2?"READY":"INSUFFICIENT_POINTS"}]:[];
  for(const reading of readings){const key=reading.wavelengthNm;if(!waves.has(key))waves.set(key,[]);waves.get(key).push(reading);}
  return [...waves].map(([wavelengthNm,points])=>({stage,wavelengthNm,points,status:wavelengthNm==null?"UNKNOWN_WAVELENGTH":new Set(points.map(p=>Date.parse(p.capturedAt))).size>=2?"READY":"INSUFFICIENT_POINTS"}));
 });
}
