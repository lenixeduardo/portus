import {pairReadings,forecast} from "./engine.mjs";
import {observations} from "./observations.mjs";

export function processBatch(items,profile,now,profileState="NO_APPROVED_PROFILE"){
 const b=items[0],{readings,issues:readingIssues}=observations(items);
 const base={batchId:b.batchId,batchCode:b.batchCode,productId:b.productId,readings,readingIssues};
 if(!profile)return {...base,status:profileState};
 try{
  const {pairs,issues,releaseReview}=pairReadings(items.filter(r=>r.id!==null),profile);
  return {...base,pairs,issues,forecast:releaseReview?{status:"FINAL_RELEASE_REVIEW",model:"rev03-absorbance",advisoryOnly:true}:forecast(profile,pairs,now,b.openedAt)};
 }catch{return {...base,status:"DATA_REVIEW_REQUIRED"}}
}
