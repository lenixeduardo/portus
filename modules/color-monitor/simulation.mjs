import {validateProfile,pairReadings,forecast} from "./engine.mjs";
import {attendance,evidenceKey,summarize,ms} from "./lifecycle.mjs";
export function simulate(input, start = Date.now()) {
 const {scenario,weight,wavelengthNm,stepMinutes,samples}=input;
 if(!["normal","late","pending","invalid"].includes(scenario)||!Number.isFinite(weight)||weight<=0||weight>100000||!Number.isFinite(wavelengthNm)||wavelengthNm<=0||wavelengthNm>1500||!Array.isArray(samples)||samples.length<1||samples.length>50||samples.some((s,i)=>!Number.isFinite(s.minute)||s.minute<0||s.minute>10080||!Number.isFinite(s.absorbance)||s.absorbance<0||s.absorbance>10||(i===0?s.minute!==0:s.minute<=samples[i-1].minute)))throw Error("Invalid simulation input");
 const p=validateProfile({productId:"1",productCode:"SIMULACAO",description:"Dados sintéticos",revision:1,responsible:"SIMULACAO",updatedAt:new Date(start).toISOString(),approved:true,finalMin:.99,finalMax:1.05,finalTimeMin:300,maxIntervalMin:30,preparationMin:3,safetyMin:2,pairWindowMin:5,lateToleranceMin:2,minRate:.001,maxRate:.02,wavelengthNm,stations:[{stationId:"1",scaleId:"2",spectrometerId:"3"}],stages:[{minute:0,min:.15,max:.17,timeToleranceMin:5,colorTolerance:.01},{minute:60,min:.635,max:.645,timeToleranceMin:5,colorTolerance:.01},{minute:115,min:.99,max:1.01,timeToleranceMin:5,colorTolerance:.01}]});
 const at=m=>new Date(start+m*60000).toISOString(), openedAt=at(0), rows=[],alarms=[],history=[],steps=[],seen=new Set();
 let now=at(0), pairs=[],issues=[],latest;
 const row=(id,equipmentId,time,value,extra={})=>({id:String(id),batchId:"SIM-001",productId:"1",stationId:"1",equipmentId:String(equipmentId),sessionId:String(id),sessionStatus:"completed",sector:"PRODUCTION",capturedAt:time,value:String(value),operatorId:"1",...extra});
 function cycle(minute){
  now=at(minute);
  ({pairs,issues}=pairReadings(rows,p));
  latest=forecast(p,pairs,now,openedAt);
  const key=evidenceKey({forecast:latest,pairs});
  if(latest.alarmAt&&!seen.has(key)){seen.add(key);history.unshift({batch_id:"SIM-001",revision:1,payload:latest});}
  for(const a of alarms.filter(a=>!a.captured_at)){
   const result=attendance(a,pairs,now);
   if(result)Object.assign(a,{captured_at:result.capturedAt,delay_seconds:String(result.delaySeconds),late:result.late});
  }
  if(latest.alarmAt&&!alarms.some(a=>!a.captured_at)&&ms(latest.alarmAt)<=ms(now)&&!alarms.some(a=>a.key===key)){
   alarms.push({id:String(alarms.length+1),key,batch_id:"SIM-001",product_id:"1",scheduled_at:latest.alarmAt,issued_at:now,tolerance_minutes:p.lateToleranceMin,baseline_reading_id:pairs.at(-1)?.colorReadingId??null,baseline_at:pairs.at(-1)?.colorAt??null,captured_at:null,delay_seconds:null,late:null});
  }
  steps.push({minute,absorbance:pairs.at(-1)?.absorbance??null,status:latest.status,indicators:summarize(alarms,now)});
 }
 function capture(minute,abs,invalid=false){
  const id=rows.length+1;
  rows.push(row(id,2,at(minute-.1),weight),row(id+1,3,at(minute),abs,{operatorId:"2",wavelengthNm:invalid?null:wavelengthNm}));
  cycle(minute);
 }
 for(const [i,s] of samples.entries()){
  const minute=s.minute+1;
  if(i>=3&&latest.alarmAt){
    const due=Math.max((ms(latest.alarmAt)-start)/60000,(ms(now)-start)/60000);
    if(due<minute)cycle(due);
  }
  capture(minute,s.absorbance,scenario==="invalid"&&i===0);
 }
 if(latest.alarmAt){
  const due=Math.max((ms(latest.alarmAt)-start)/60000,(ms(now)-start)/60000);
  if(scenario==="pending"||scenario==="late"||scenario==="normal"){
   cycle(due);
   if(scenario==="pending")cycle(due+5);
   else capture(due+(scenario==="late"?5:1),Math.min(10,samples.at(-1).absorbance+.01));
  }
 }
 return {synthetic:true,scenario,clock:now,steps,issues,report:{snapshot:{observed_at:now,payload:{batches:[{batchId:"SIM-001",batchCode:"SIM-001",pairs,issues,forecast:latest}]}},alarms:alarms.map(({key,...a})=>a),history,indicators:summarize(alarms,now),stale:false}};
}
