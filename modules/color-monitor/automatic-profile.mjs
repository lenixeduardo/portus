import {validateProfile, pairReadings} from "./engine.mjs";
import {createHash} from "node:crypto";

// Completed production capture sessions can provide evidence while the lot is open.
export function buildAutomaticProfile(rows, productId, revision, now, diagnostic = {}, { targetWavelength = null } = {}) {
 const lots=new Map();
 for(const row of rows) {
  if(String(row.productId)!==String(productId))continue;
  if(!lots.has(String(row.batchId)))lots.set(String(row.batchId),[]);
  lots.get(String(row.batchId)).push(row);
 }
 Object.assign(diagnostic,{lots:lots.size,eligibleLots:0,compatibleLots:0,requiredLots:3,requiredSpectra:3,rejections:{}});
 const reject=code=>{diagnostic.rejections[code]=(diagnostic.rejections[code]??0)+1};
 const eligible=[];
 for(const [batchId, items] of lots) {
  const production=items.filter(r=>r.sector==="PRODUCTION"&&r.sessionStatus==="completed"&&r.id!=null);
  const spectra=production.filter(r=>r.wavelengthNm!=null&&String(r.equipmentId)===String(r.wavelengthEquipmentId));
  if(spectra.length<3){reject("INSUFFICIENT_SPECTRA");continue;}
  const wavelength=Number(spectra[0].wavelengthNm);
  if(!Number.isFinite(wavelength)||wavelength<=0||wavelength>1500||spectra.some(r=>Number(r.wavelengthNm)!==wavelength)){reject("INVALID_WAVELENGTH");continue;}
  // Reject mixed lots before selecting a wavelength, so filtering never salvages part of a lot.
  if(targetWavelength!==null&&wavelength!==targetWavelength)continue;
  const stations=[];
  let invalid=false;
  for(const stationId of new Set(spectra.map(r=>String(r.stationId)))) {
   if(!/^\d+$/.test(stationId)){invalid=true;break}
   const stationSpectra=spectra.filter(r=>String(r.stationId)===stationId);
   const spectrometerId=String(stationSpectra[0].equipmentId);
   if(stationSpectra.some(r=>String(r.equipmentId)!==spectrometerId)){invalid=true;break}
   const weights=production.filter(r=>String(r.stationId)===stationId&&String(r.equipmentId)!==spectrometerId&&r.wavelengthNm==null);
   const ids=[...new Set(weights.map(r=>String(r.equipmentId)))];
   if(ids.length!==1||!/^\d+$/.test(ids[0])){invalid=true;break}
   stations.push({stationId,scaleId:ids[0],spectrometerId});
  }
  if(invalid||!stations.length){reject("INVALID_STATION_OR_SCALE");continue;}
  const preliminary={productId:String(productId),productCode:"AUTO",description:"Histórico operacional",revision,responsible:"PORTUS",updatedAt:now,approved:true,
   finalMin:0.001,finalMax:100000,finalTimeMin:1,maxIntervalMin:30,preparationMin:2,safetyMin:2,pairWindowMin:60,lateToleranceMin:2,minRate:0,maxRate:100000,wavelengthNm:wavelength,stations,
   stages:[{minute:0,min:0,max:1,timeToleranceMin:0,colorTolerance:0},{minute:1,min:1,max:2,timeToleranceMin:0,colorTolerance:0}]};
  const {pairs,issues}=pairReadings(production,preliminary);
  if(issues.length||pairs.length!==spectra.length||pairs.length<3||pairs.some((p,i)=>i>0&&p.absorbance<=pairs[i-1].absorbance)){reject("INVALID_PAIRS_OR_PROGRESSION");continue;}
  const duration=pairs.at(-1).elapsedMinutes;
  if(!Number.isFinite(duration)||duration<=0){reject("INVALID_DURATION");continue;}
  eligible.push({batchId,pairs,wavelength,stations,duration,productCode:items[0].productCode});
 }
 diagnostic.eligibleLots=eligible.length;
 if(eligible.length<3)return null;
 const key=l=>JSON.stringify([l.wavelength,l.stations.sort((a,b)=>a.stationId.localeCompare(b.stationId))]);
 const groups=new Map();
 for(const lot of eligible){const k=key(lot);groups.set(k,[...(groups.get(k)??[]),lot])}
 const group=[...groups.values()].sort((a,b)=>b.length-a.length)[0];
 diagnostic.compatibleLots=group.length;
 if(group.length<3)return null;
 const duration=Math.min(...group.map(l=>l.duration));
 const minutes=[0,duration/2,duration];
 const stages=minutes.map(minute=>{
  const values=group.map(l=>{
   const next=l.pairs.findIndex(p=>p.elapsedMinutes>=minute);
   if(next===0)return l.pairs[0].absorbance;
   const a=l.pairs[next-1],b=l.pairs[next];
   return a.absorbance+(b.absorbance-a.absorbance)*(minute-a.elapsedMinutes)/(b.elapsedMinutes-a.elapsedMinutes);
  }).sort((a,b)=>a-b);
  return {minute,min:values[0],max:values.at(-1),timeToleranceMin:0,colorTolerance:0};
 });
 if(stages.some((s,i)=>i>0&&(s.min+s.max)<=stages[i-1].min+stages[i-1].max)){reject("INVALID_REFERENCE_STAGES");return null;}
 const gaps=group.flatMap(l=>l.pairs.slice(1).map(p=>p.intervalMinutes));
 const interval=Math.max(...gaps);
 const rates=group.flatMap(l=>l.pairs.slice(1).map(p=>(p.absorbance-l.pairs[p.sampleNumber-2].absorbance)/p.intervalMinutes));
 const finalValues=group.map(l=>l.pairs.at(-1).absorbance);
 const lead=Math.max(1,interval*.2);
 const sourceFingerprint=createHash("sha256").update(JSON.stringify(group.map(l=>[l.batchId,l.pairs.map(p=>[p.weightReadingId,p.colorReadingId,p.weight,p.absorbance,p.colorAt])]))).digest("hex");
 const profile={productId:String(productId),productCode:String(group[0].productCode??productId),description:"Referência derivada de capturas válidas",revision,responsible:"PORTUS (automático)",updatedAt:now,approved:true,source:"automatic-captures-v2",sourceBatchIds:group.map(l=>l.batchId),sourceFingerprint,
  finalMin:Math.min(...finalValues),finalMax:Math.max(...finalValues),finalTimeMin:duration,maxIntervalMin:interval+lead+1,preparationMin:lead/2,safetyMin:lead/2,pairWindowMin:Math.max(1,...group.flatMap(l=>l.pairs.map(p=>(Date.parse(p.colorAt)-Date.parse(p.weightAt))/60000)))+1,lateToleranceMin:Math.max(1,interval*.1),minRate:Math.min(...rates),maxRate:Math.max(...rates),wavelengthNm:group[0].wavelength,stations:group[0].stations,stages};
 try{return validateProfile(profile)}catch{reject("INVALID_REFERENCE_PROFILE");return null}
}
