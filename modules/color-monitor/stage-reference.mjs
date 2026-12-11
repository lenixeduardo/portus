import {buildAutomaticProfile} from "./automatic-profile.mjs";
import {pairReadings,forecast} from "./engine.mjs";
export const scopeKey=(product,stage,wave)=>JSON.stringify([String(product),Number(stage),Number(wave)]);
// Keep other wavelengths in the pairing stream: their weights must not be reused.
export function stagePairs(rows,profile){
 const scoped=rows.filter(r=>String(r.productId)===String(profile.productId)&&Number(r.stageNumber)===profile.stageNumber);
 const result=pairReadings(scoped,profile);
 return {...result,pairs:result.pairs.map(p=>({...p,stageNumber:profile.stageNumber,wavelengthNm:profile.wavelengthNm}))};
}
export function buildStageReferences(rows,now){
 const scopes=new Map();
 for(const r of rows){
  const stage=Number(r.stageNumber),wave=Number(r.wavelengthNm);
  if(!Number.isInteger(stage)||stage<1||stage>4||!Number.isFinite(wave)||wave<=0||wave>1500)continue;
  const key=scopeKey(r.productId,stage,wave);
  scopes.set(key,{productId:String(r.productId),stage,wave});
 }
 return [...scopes].map(([key,{productId,stage,wave}])=>{
  const scoped=rows.filter(r=>String(r.productId)===productId&&Number(r.stageNumber)===stage);
  // Conservative: mixed wavelength lots are rejected by the existing validated builder.
  const diagnostic={};
  const candidate=buildAutomaticProfile(scoped,productId,1,now,diagnostic,{targetWavelength:wave});
  const profile=candidate?.wavelengthNm===wave?{...candidate,stageNumber:stage}:null;
  return {key,productId,stageNumber:stage,wavelengthNm:wave,diagnostic,profile};
 });
}
export function stageForecasts(rows,references,now){
 const b=rows[0];
 if(b.stagesFinishedAt)return [];
 return references.filter(p=>String(p.productId)===String(b.productId)&&p.stageNumber===Number(b.currentStage)).map(p=>{
  const {pairs,issues,releaseReview}=stagePairs(rows,p);
  const result=releaseReview?{status:"FINAL_RELEASE_REVIEW",advisoryOnly:true}:forecast(p,pairs,now,b.openedAt);
  // Stage references are advisory; no stage completion estimate or automatic transition.
  const {estimatedFinalAt,estimatedMaximumAt,...advisory}=result;
  return {stageNumber:p.stageNumber,wavelengthNm:p.wavelengthNm,revision:p.revision,pairs,issues,forecast:advisory};
 });
}
