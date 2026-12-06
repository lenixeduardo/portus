import test from "node:test";
import assert from "node:assert/strict";
import {validateProfile,parseReading,pairReadings,forecast} from "./engine.mjs";
const p={
  "productId": "1",
  "productCode": "TEST",
  "description": "Synthetic",
  "revision": 1,
  "responsible": "QA",
  "updatedAt": "2026-01-01",
  "approved": true,
  "finalMin": 0.99,
  "finalMax": 1.05,
  "finalTimeMin": 115,
  "maxIntervalMin": 30,
  "preparationMin": 3,
  "safetyMin": 2,
  "pairWindowMin": 5,
  "lateToleranceMin": 2,
  "minRate": 0.001,
  "maxRate": 0.02,
  "wavelengthNm": 610,
  "stations": [
    {
      "stationId": "1",
      "scaleId": "2",
      "spectrometerId": "3"
    }
  ],
  "stages": [
    {
      "minute": 0,
      "min": 0.15,
      "max": 0.17,
      "timeToleranceMin": 5,
      "colorTolerance": 0.01
    },
    {
      "minute": 60,
      "min": 0.635,
      "max": 0.645,
      "timeToleranceMin": 5,
      "colorTolerance": 0.01
    },
    {
      "minute": 100,
      "min": 0.915,
      "max": 0.925,
      "timeToleranceMin": 5,
      "colorTolerance": 0.01
    },
    {
      "minute": 115,
      "min": 0.99,
      "max": 1.01,
      "timeToleranceMin": 5,
      "colorTolerance": 0.01
    }
  ]
};
const row=(id,equipmentId,minute,value,extra={})=>({id:String(id),batchId:"10",productId:"1",stationId:"1",equipmentId:String(equipmentId),sessionId:"1",sessionStatus:"completed",sector:"PRODUCTION",capturedAt:new Date(Date.UTC(2026,0,1,0,minute)).toISOString(),value,operatorId:"1",wavelengthNm:610,...extra});
test("valid pair",()=>assert.equal((()=>pairReadings([row(1,2,0,"1,25"),row(2,3,1,"0,16")],p).pairs.length===1)(),true));
test("ambiguous",()=>assert.equal((()=>pairReadings([row(1,2,0,"1"),row(2,2,1,"2"),row(3,3,2,"0.16")],p).issues.some(x=>x.code==="AMBIGUOUS_WEIGHT"))(),true));
test("cross batch",()=>assert.equal((()=>pairReadings([row(1,2,0,"1"),row(2,3,1,"0.16",{batchId:"11"})],p).pairs.length===0)(),true));
test("laboratory excluded",()=>assert.equal((()=>pairReadings([row(1,2,0,"1"),row(2,3,1,"0.16",{sector:"LABORATORY"})],p).pairs.length===0)(),true));
test("unknown wavelength",()=>assert.equal((()=>pairReadings([row(1,2,0,"1"),row(2,3,1,"0.16",{wavelengthNm:null})],p).issues.some(x=>x.code==="WAVELENGTH_UNVERIFIED"))(),true));
test("duplicates",()=>assert.equal((()=>{const r=row(1,2,0,"1");return pairReadings([r,r,row(2,3,1,"0.16")],p).pairs.length===1})(),true));
test("no forecast before third sample",()=>{const q=pairReadings([row(1,2,0,"1"),row(2,3,1,"0.16"),row(3,2,10,"1"),row(4,3,11,"0.24")],p);const f=forecast(p,q.pairs,"2026-01-01T00:11:00Z","2026-01-01T00:00:00Z");assert.equal(f.alarmAt,undefined);assert.equal(f.status,"COLLECTING_INITIAL_SAMPLES");});
test("limit",()=>assert.equal((()=>forecast(p,pairReadings([row(1,2,0,"1"),row(2,3,1,"1.05")],p).pairs,"2026-01-01T00:01:00Z","2026-01-01T00:00:00Z").status==="LIMIT_REACHED")(),true));
test("no samples",()=>assert.equal((()=>forecast(p,[],"2026-01-01T00:03:00Z","2026-01-01T00:00:00Z").overdue)(),false));
test("unapproved",()=>assert.equal((()=>{try{validateProfile({...p,approved:false});return false}catch{return true}})(),true));

test("local regression is bounded by conservative historical rate",()=>{
 const q=pairReadings([row(1,2,0,"1"),row(2,3,1,"0.16"),row(3,2,10,"1"),row(4,3,11,"0.24"),row(5,2,20,"1"),row(6,3,21,"0.32")],p);
 const f=forecast({...p,maxForecastMin:10},q.pairs,"2026-01-01T00:21:00Z","2026-01-01T00:00:00Z");
 assert.ok(Math.abs(f.observedRate-.008)<1e-9);
 assert.equal(f.planningRate,.02);
 assert.ok(Date.parse(f.nextAnalysisAt)<=Date.parse("2026-01-01T00:31:00Z"));
 assert.equal(f.estimatedMaximumAt,null);
});
test("falling series triggers immediate review",()=>{
 const q=pairReadings([row(1,2,0,"1"),row(2,3,1,"0.24"),row(3,2,10,"1"),row(4,3,11,"0.16"),row(5,2,20,"1"),row(6,3,21,"0.15")],p);
 const f=forecast(p,q.pairs,"2026-01-01T00:21:00Z","2026-01-01T00:00:00Z");
 assert.equal(f.status,"REVIEW_REQUIRED");
 assert.ok(Date.parse(f.alarmAt)<=Date.parse("2026-01-01T00:21:00Z"));
 assert.equal(f.estimatedMaximumAt,null);
});
test("invalid forecast horizon rejected",()=>assert.throws(()=>validateProfile({...p,maxForecastMin:0})));

test("different operators pair successfully with individual traceability",()=>{
 const q=pairReadings([row(1,2,0,"1.25",{operatorId:"11"}),row(2,3,1,"0.16",{operatorId:"22"})],p);
 assert.equal(q.pairs.length,1);
 assert.equal(q.issues.length,0);
 assert.equal(q.pairs[0].weightOperatorId,"11");
 assert.equal(q.pairs[0].colorOperatorId,"22");
 assert.equal(q.pairs[0].operatorId,"22");
});
test("unknown operator stays unknown without discarding valid capture",()=>{
 const q=pairReadings([row(1,2,0,"1.25",{operatorId:null}),row(2,3,1,"0.16",{operatorId:"22"})],p);
 assert.equal(q.pairs.length,1);
 assert.equal(q.pairs[0].weightOperatorId,null);
 assert.equal(q.pairs[0].colorOperatorId,"22");
});
test("different operators do not bypass ambiguous or expired weight rules",()=>{
 const a=pairReadings([row(1,2,0,"1",{operatorId:"11"}),row(2,2,1,"2",{operatorId:"22"}),row(3,3,2,"0.16",{operatorId:"33"})],p);
 assert.equal(a.pairs.length,0);assert.ok(a.issues.some(i=>i.code==="AMBIGUOUS_WEIGHT"));
 const b=pairReadings([row(1,2,0,"1",{operatorId:"11"}),row(2,3,6,"0.16",{operatorId:"22"})],p);
 assert.equal(b.pairs.length,0);assert.ok(b.issues.some(i=>i.code==="MISSING_WEIGHT"));
});
test("forecast accepts samples across operators",()=>{
 const q=pairReadings([row(1,2,0,"1",{operatorId:"11"}),row(2,3,1,"0.16",{operatorId:"22"}),row(3,2,10,"1",{operatorId:"33"}),row(4,3,11,"0.24",{operatorId:"44"})],p);
 assert.equal(q.pairs.length,2);
 assert.equal(forecast(p,q.pairs,"2026-01-01T00:11:00Z","2026-01-01T00:00:00Z").confidence,"none");
});

test("three lab weights then shared spectrometer are classified outside production",()=>{const q=pairReadings([row(1,2,0,"1"),row(2,3,1,"0.16"),row(3,2,2,"1",{sector:"LABORATORY"}),row(4,2,3,"1",{sector:"LABORATORY"}),row(5,2,4,"1",{sector:"LABORATORY"}),row(6,3,5,"0.99")],p);assert.equal(q.pairs.length,1);assert.equal(q.releaseReview,true);});
