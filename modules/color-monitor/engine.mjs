export function validateProfile(p) {
  const positive=["maxIntervalMin","preparationMin","safetyMin","pairWindowMin","finalTimeMin","maxRate"];
  if (!p || !/^\d+$/.test(String(p.productId)) || !Number.isInteger(p.revision) || p.revision<1 || !p.responsible || !Number.isFinite(Date.parse(p.updatedAt))) throw Error("Invalid profile identity");
  if (!p.approved || !p.productCode || !p.description) throw Error("Profile not approved");
  for(const k of positive) if(!Number.isFinite(p[k]) || p[k]<=0) throw Error("Invalid "+k);
  for(const k of ["lateToleranceMin","minRate"]) if(!Number.isFinite(p[k]) || p[k]<0) throw Error("Invalid "+k);
  if (!(p.maxIntervalMin>p.preparationMin+p.safetyMin) || !(p.maxRate>=p.minRate) || !(p.finalMin>0 && p.finalMax>=p.finalMin) || !Number.isFinite(p.finalMax)) throw Error("Invalid process limits");
  if (!Number.isFinite(p.wavelengthNm)||p.wavelengthNm<=0||p.wavelengthNm>1500||!Array.isArray(p.stages)||p.stages.length<2) throw Error("Invalid reference");
  for(let i=0;i<p.stages.length;i++){const s=p.stages[i], prev=p.stages[i-1];if(![s.minute,s.min,s.max,s.timeToleranceMin,s.colorTolerance].every(Number.isFinite)||s.minute<0||s.min<0||s.max<s.min||s.max>p.finalMax||s.timeToleranceMin<0||s.colorTolerance<0||(prev&&(s.minute<=prev.minute||(s.min+s.max)<= (prev.min+prev.max))))throw Error("Invalid stage");}
  if(p.stages[0].minute!==0||p.stages.at(-1).minute>p.finalTimeMin)throw Error("Invalid reference time");
  if(!Array.isArray(p.stations)||!p.stations.length||p.stations.some(s=>!["stationId","scaleId","spectrometerId"].every(k=>/^\d+$/.test(String(s[k])))||String(s.scaleId)===String(s.spectrometerId))||new Set(p.stations.map(s=>String(s.stationId))).size!==p.stations.length)throw Error("Invalid station mapping");
  return p;
}

export function parseReading(v) { if(typeof v!=="string"||! /^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(v.trim())) return null; const n=Number(v.trim().replace(",","."));return Number.isFinite(n)?n:null; }

export function pairReadings(rows,p) {
  validateProfile(p);
  const pairs=[],issues=[],pending=new Map(),seen=new Set();
  const sorted=[...rows].sort((a,b)=>Date.parse(a.capturedAt)-Date.parse(b.capturedAt)||String(a.id).localeCompare(String(b.id),undefined,{numeric:true}));
  for(const r of sorted){
    if(seen.has(String(r.id)))continue; seen.add(String(r.id));
    if(r.sector!=="PRODUCTION"||r.sessionStatus!=="completed")continue;
    const mapping=p.stations.find(s=>String(s.stationId)===String(r.stationId));if(!mapping)continue;
    const scale=String(r.equipmentId)===String(mapping.scaleId), spectro=String(r.equipmentId)===String(mapping.spectrometerId);
    if(!scale&&!spectro)continue;
    const key=JSON.stringify([String(r.batchId),String(r.productId),String(r.stationId)]);
    const t=Date.parse(r.capturedAt),v=parseReading(r.value);
    if(String(r.productId)!==String(p.productId)||!Number.isFinite(t)||r.parseError||v===null||!r.sessionId){issues.push({readingId:r.id,code:"INVALID_READING"});pending.delete(key);continue;}
    if(scale){const prior=pending.get(key)||[];pending.set(key,[...prior.filter(x=>t-x.time<=p.pairWindowMin*60000),{row:r,time:t,value:v}]);continue;}
    const candidates=(pending.get(key)||[]).filter(x=>t>x.time&&t-x.time<=p.pairWindowMin*60000);
    pending.delete(key);
    if(r.wavelengthNm==null||Number(r.wavelengthNm)!==p.wavelengthNm){issues.push({readingId:r.id,code:"WAVELENGTH_UNVERIFIED"});continue;}
    if(candidates.length!==1){issues.push({readingId:r.id,code:candidates.length?"AMBIGUOUS_WEIGHT":"MISSING_WEIGHT"});continue;}
    const w=candidates[0];if(w.value<=0){issues.push({readingId:r.id,code:"INVALID_WEIGHT"});continue;}
    if(w.row.operatorId!=null&&r.operatorId!=null&&String(w.row.operatorId)!==String(r.operatorId)){issues.push({readingId:r.id,code:"OPERATOR_MISMATCH"});continue;}
    pairs.push({batchId:r.batchId,productId:r.productId,stationId:r.stationId,weightReadingId:w.row.id,colorReadingId:r.id,scaleId:w.row.equipmentId,spectrometerId:r.equipmentId,weightAt:w.row.capturedAt,colorAt:r.capturedAt,weight:w.value,absorbance:v,operatorId:r.operatorId??w.row.operatorId??null});
  }
  for(const items of pending.values())for(const item of items)issues.push({readingId:item.row.id,code:"WEIGHT_WITHOUT_COLOR"});
  return {pairs,issues};
}

export function forecast(p,pairs,now,openedAt) {
  validateProfile(p); const nowMs=Date.parse(now),start=Date.parse(openedAt);
  if(!Number.isFinite(nowMs)||!Number.isFinite(start)||start>nowMs)throw Error("Invalid clock");
  const samples=[...pairs].sort((a,b)=>Date.parse(a.colorAt)-Date.parse(b.colorAt));
  if(samples.some(s=>!Number.isFinite(Date.parse(s.colorAt))||Date.parse(s.colorAt)>nowMs||Date.parse(s.colorAt)<start||!Number.isFinite(s.absorbance)||s.absorbance<0)||new Set(samples.map(s=>String(s.batchId))).size>1||samples.some(s=>String(s.productId)!==String(p.productId)))throw Error("Invalid sample series");
  const iso=t=>new Date(t).toISOString(), minute=60000, latest=samples.at(-1);
  const lead=p.preparationMin+p.safetyMin;
  if(!latest)return {status:"AWAITING_FIRST_ANALYSIS",nextAnalysisAt:iso(start),alarmAt:iso(start-lead*minute),overdue:nowMs>start+p.lateToleranceMin*minute,confidence:"none",model:"rev02-linear-v1"};
  const last=Date.parse(latest.colorAt), a=latest.absorbance, previous=samples.at(-2);
  const elapsed=(last-Date.parse(samples[0].colorAt))/minute;
  const stage=p.stages.find(s=>s.minute>elapsed);
  const referenceIndex=Math.max(1,p.stages.findIndex(s=>s.minute>elapsed));
  const right=p.stages[referenceIndex],left=p.stages[referenceIndex-1];
  const referenceRate=((right.min+right.max)-(left.min+left.max))/2/(right.minute-left.minute);
  const observed=previous?(a-previous.absorbance)/((last-Date.parse(previous.colorAt))/minute):null;
  const reliable=observed!==null&&Number.isFinite(observed)&&observed>0&&observed>=p.minRate&&observed<=p.maxRate;
  const rate=reliable?observed:Math.max(referenceRate,p.maxRate);
  const anomalies=[];
  if(previous&&!reliable)anomalies.push("ABNORMAL_RATE");
  if(a>=p.finalMax)anomalies.push("MAXIMUM_REACHED");
  const firstTime=Date.parse(samples[0].colorAt);
  const target=stage?Math.min(stage.min,p.finalMin):p.finalMin;
  const atTarget=a>=target?last:last+(target-a)/rate*minute;
  const atMax=a>=p.finalMax?last:last+(p.finalMax-a)/rate*minute;
  const candidates=[last+p.maxIntervalMin*minute,atTarget,atMax,firstTime+p.finalTimeMin*minute];
  if(stage)candidates.push(firstTime+stage.minute*minute);
  const due=Math.max(last,Math.min(...candidates)),alarm=due-lead*minute;
  const expectedStage=[...p.stages].reverse().find(s=>s.minute<=elapsed+s.timeToleranceMin);
  if(expectedStage&&Math.abs(elapsed-expectedStage.minute)<=expectedStage.timeToleranceMin&&(a<expectedStage.min-expectedStage.colorTolerance||a>expectedStage.max+expectedStage.colorTolerance))anomalies.push("REFERENCE_DEVIATION");
  return {model:"rev02-linear-v1",revision:p.revision,status:a>=p.finalMax?"LIMIT_REACHED":a>=p.finalMin?"FINAL_RANGE_REVIEW":anomalies.length?"REVIEW_REQUIRED":nowMs>=alarm?"ALARM_DUE":"MONITORING",confidence:reliable?"observed":"reference-conservative",observedRate:Number.isFinite(observed)?observed:null,planningRate:rate,nextAnalysisAt:iso(due),alarmAt:iso(alarm),estimatedMaximumAt:iso(atMax),overdue:nowMs>alarm+p.lateToleranceMin*minute,anomalies};
}
