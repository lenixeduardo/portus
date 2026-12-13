import test from "node:test";
import assert from "node:assert/strict";
import {observations} from "./observations.mjs";
import {processBatch} from "./process-batch.mjs";

const row=(id,time,value,operatorId="11",extra={})=>({id:String(id),batchId:"1",batchCode:"93994",productId:"2",sessionStatus:"completed",sector:"PRODUCTION",equipmentId:"7",wavelengthEquipmentId:"7",equipmentName:"Espectrofotômetro",valueRaw:`A= ${value}\n610 nm`,value,operatorId,capturedAt:`2026-12-07T${time}-03:00`,wavelengthNm:610,...extra});
test("93994 keeps three real readings across operators without predictive profile",()=>{
 const rows=[row(3,"11:22:53","0,510","13"),row(1,"09:13:04","0.397"),row(2,"10:39:12","0.461","12"),row(2,"10:39:12","0.461","12")];
 const {readings,issues}=observations(rows);
 assert.equal(readings.length,3);assert.equal(issues.length,0);
 assert.deepEqual(readings.map(r=>r.absorbance),[.397,.461,.510]);
 assert.equal(readings.at(-1).wavelengthNm,610);
 assert.deepEqual(readings.map(r=>r.operatorId),["11","12","13"]);
});
test("snapshot batch exposes latest capture without creating a forecast",()=>{
 const rows=[row(1,"09:13:04","0.397"),row(2,"10:39:12","0.461","12"),row(3,"11:22:53","0.510","13")];
 const batch=processBatch(rows,null,"2026-12-07T15:00:00Z");
 assert.equal(batch.status,"NO_APPROVED_PROFILE");
 assert.equal(batch.readings.length,3);
 assert.equal(batch.readings.at(-1).absorbance,.510);
 assert.equal(batch.forecast,undefined);
 assert.equal(batch.pairs,undefined);
});
test("rejects invalid spectrometer measurements and ignores other equipment",()=>{
 const rows=[row(1,"09:13:04",null,"11",{valueRaw:"A= 0.397\n610 nm"}),row(2,"09:14:04","invalid","11",{valueRaw:"A= ???"}),row(3,"09:15:04",".500","11",{parseError:"parse failed"}),row(4,"09:16:04","12","11",{equipmentId:"8",wavelengthEquipmentId:"7",equipmentName:"Balança"}),row(5,"09:17:04","7","11",{equipmentId:"9",wavelengthEquipmentId:"7",equipmentName:"pH-metro"})];
 const {readings,issues}=observations(rows);
 assert.equal(readings.length,1);assert.equal(readings[0].absorbance,.397);
 assert.deepEqual(issues.map(x=>x.readingId),["2","3"]);
});
test("historic named spectrometer without a wavelength is retained as a real reading",()=>{
 const {readings}=observations([row(1,"09:13:04","0.397","11",{wavelengthEquipmentId:null,wavelengthNm:null,valueRaw:"0.397"})]);
 assert.equal(readings[0].absorbance,.397);assert.equal(readings[0].wavelengthNm,null);
});
test("explicit A value takes precedence over an unrelated parsed number",()=>{
 const {readings}=observations([row(1,"09:13:04","610","11",{valueRaw:"A= 0.397\n610 nm"})]);
 assert.equal(readings[0].absorbance,.397);
});

test("stage curves isolate historical readings and wavelength without a predictive profile",()=>{
 const rows=[row(1,"09:13:04","0.397","11",{currentStage:2,stageNumber:1}),row(2,"10:39:12","0.461","12",{currentStage:2,stageNumber:2}),row(3,"11:22:53","0.510","13",{currentStage:2,stageNumber:2}),row(4,"08:00:00","0.300","11",{currentStage:2,stageNumber:null}),row(5,"11:30:00","0.600","13",{currentStage:2,stageNumber:2,wavelengthNm:620})];
 const batch=processBatch(rows,null,"2026-12-07T15:00:00Z");
 assert.equal(batch.status,"STAGE_REFERENCE_REQUIRED");assert.equal(batch.forecast,undefined);
 assert.equal(batch.observationCurves.length,3);
 assert.deepEqual(batch.observationCurves.find(c=>c.stage===2&&c.wavelengthNm===null).points.map(p=>p.absorbance),[.461,.510,.600]);
 assert.equal(batch.observationCurves.find(c=>c.stage===2&&c.wavelengthNm===null).status,"READY");
 assert.equal(batch.observationCurves.find(c=>c.stage===null).status,"INSUFFICIENT_POINTS");
});
