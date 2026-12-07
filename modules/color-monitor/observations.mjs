import {parseReading} from "./engine.mjs";

// Operational measurements are independent of the approved forecasting profile.
export function observations(rows){
 const readings=[],issues=[],seen=new Set();
 for(const r of rows){
  if(r.id==null||seen.has(String(r.id)))continue;
  seen.add(String(r.id));
  if(r.sessionStatus!=="completed"||r.sector!=="PRODUCTION")continue;
  const name=String(r.equipmentName??"");
  const identified=String(r.equipmentId)===String(r.wavelengthEquipmentId) && r.wavelengthEquipmentId!=null;
  const named=/espectrofot[oô]metro|spectrophotometer|spectrometer/i.test(name);
  if(!identified&&!named)continue;
  const raw=String(r.valueRaw??"");
  const embedded=/\bA\s*=\s*([0-9]+(?:[.,][0-9]+)?)\b/i.exec(raw);
  const wavelength=/\b([0-9]+(?:[.,][0-9]+)?)\s*nm\b/i.exec(raw);
  const absorbance=embedded?parseReading(embedded[1]):parseReading(r.value);
  const nm=r.wavelengthNm??(wavelength?parseReading(wavelength[1]):null);
  if(r.parseError||absorbance===null||absorbance<0||!Number.isFinite(Date.parse(r.capturedAt))||
     (nm!=null&&(!Number.isFinite(Number(nm))||Number(nm)<=0||Number(nm)>1500))){
   issues.push({readingId:r.id,code:"INVALID_COLOR_READING"});continue;
  }
  readings.push({readingId:r.id,absorbance,wavelengthNm:nm==null?null:Number(nm),capturedAt:r.capturedAt,operatorId:r.operatorId??null});
 }
 readings.sort((a,b)=>Date.parse(a.capturedAt)-Date.parse(b.capturedAt)||String(a.readingId).localeCompare(String(b.readingId),undefined,{numeric:true}));
 return {readings,issues};
}
