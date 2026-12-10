import test from "node:test";
import assert from "node:assert/strict";
import {buildAutomaticProfile} from "./automatic-profile.mjs";
import {processBatch} from "./process-batch.mjs";

const origin=Date.parse("2026-12-08T10:00:00Z");
const capturedAt=minute=>new Date(origin+minute*60000).toISOString();
function lot(batchId, offset=0, flags={}) {
 const common={batchId:String(batchId),productId:"7",productCode:"COLOR A",openedAt:capturedAt(0),batchStatus:"closed",completed:true,productionClosed:true,laboratoryClosed:true,closedSource:"PORTUS",sector:"PRODUCTION",sessionStatus:"completed",stationId:"1",wavelengthEquipmentId:"3",parseError:null,...flags};
 return [0,10,20,30].flatMap((minute,i)=>[
  {...common,id:`${batchId}-${i}-w`,equipmentId:"2",sessionId:`${batchId}-${i}`,capturedAt:capturedAt(minute),value:"1",wavelengthNm:null},
  {...common,id:`${batchId}-${i}-c`,equipmentId:"3",sessionId:`${batchId}-${i}`,capturedAt:capturedAt(minute+1),value:String(.1+offset+.04*i),wavelengthNm:610}
 ]);
}
test("completed production captures derive a usable reference and forecast without a manual profile",()=>{
 const history=[...lot(1),...lot(2,.01),...lot(3,.02)];
 const p=buildAutomaticProfile(history,"7",1,capturedAt(35));
 assert.equal(p.approved,true);
 assert.deepEqual(p.sourceBatchIds,["1","2","3"]);
 assert.equal(p.wavelengthNm,610);
 assert.equal(p.stations[0].scaleId,"2");
 const open=lot(4,.015,{batchStatus:"open",completed:false,productionClosed:false,laboratoryClosed:false});
 const b=processBatch(open,p,capturedAt(35));
 assert.equal(b.pairs.length,4);
 assert.ok(b.forecast.nextAnalysisAt);
 assert.equal(b.forecast.model,"rev03-absorbance");
});
test("insufficient history does not become a reference, but open lots with valid captures do",()=>{
 assert.equal(buildAutomaticProfile([...lot(1),...lot(2)],"7",1,capturedAt(35)),null);
 const open=lot(3,0,{batchStatus:"open",completed:false,productionClosed:false,laboratoryClosed:false});
 assert.deepEqual(buildAutomaticProfile([...lot(1),...lot(2),...open],"7",1,capturedAt(35)).sourceBatchIds,["1","2","3"]);
 const allOpen=[...lot(1),...lot(2),...lot(3)].map(row=>({...row,batchStatus:"open",completed:false,productionClosed:false,laboratoryClosed:false}));
 assert.equal(buildAutomaticProfile(allOpen,"7",1,capturedAt(35)).source,"automatic-captures-v2");
});
test("ambiguous equipment or inconsistent wavelength prevents automatic reference",()=>{
 const changed=lot(3).map((r,i)=>i===0?{...r,equipmentId:"9"}:r);
 assert.equal(buildAutomaticProfile([...lot(1),...lot(2),...changed],"7",1,capturedAt(35)),null);
 const mixed=lot(3).map((r,i)=>i===1?{...r,wavelengthNm:560}:r);
 assert.equal(buildAutomaticProfile([...lot(1),...lot(2),...mixed],"7",1,capturedAt(35)),null);
});
