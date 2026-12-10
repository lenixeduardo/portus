import test from "node:test";
import assert from "node:assert/strict";
import {buildAutomaticProfile} from "./automatic-profile.mjs";
import {processBatch} from "./process-batch.mjs";

// The absorbances and capture times come from the 93994 validation fixture.
// We add synthetic weights and separate open batches because that fixture has neither.
const captures=[
 ["2026-12-07T09:13:04-03:00",.397],
 ["2026-12-07T10:39:12-03:00",.461],
 ["2026-12-07T11:22:53-03:00",.510],
];
function openLot(batchId,offset=0){
 return captures.flatMap(([time,absorbance],i)=>{
  const common={batchId:String(batchId),batchCode:`TEST-${batchId}`,productId:"2",productCode:"COLOR A",openedAt:"2026-12-07T09:00:00-03:00",batchStatus:"open",completed:false,productionClosed:false,laboratoryClosed:false,sector:"PRODUCTION",sessionStatus:"completed",sessionId:`${batchId}-${i}`,stationId:"1",wavelengthEquipmentId:"7",parseError:null};
  return [
   {...common,id:`${batchId}-${i}-w`,equipmentId:"8",operatorId:"11",capturedAt:new Date(Date.parse(time)-60000).toISOString(),value:"1",wavelengthNm:null},
   {...common,id:`${batchId}-${i}-c`,equipmentId:"7",operatorId:"12",capturedAt:new Date(time).toISOString(),value:String(absorbance+offset),wavelengthNm:610},
  ];
 });
}

test("93994 absorbance sequence builds a curve from completed captures in open test lots",()=>{
 const history=[...openLot(1),...openLot(2,.005),...openLot(3,.01)];
 const profile=buildAutomaticProfile(history,"2",1,"2026-12-07T15:00:00Z");
 assert.ok(profile);
 assert.equal(profile.source,"automatic-captures-v2");
 assert.deepEqual(profile.sourceBatchIds,["1","2","3"]);
 assert.equal(profile.stages.length,3);
 assert.equal(profile.stages[0].min,.397);
 assert.equal(profile.stages.at(-1).min,.510);
 const batch=processBatch(openLot(4,.003),profile,"2026-12-07T15:00:00Z");
 assert.equal(batch.pairs.length,3);
 assert.deepEqual(batch.issues,[]);
 assert.ok(batch.forecast.nextAnalysisAt);
 assert.equal(batch.forecast.sampleCount,3);
});
