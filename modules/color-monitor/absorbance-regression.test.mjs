import test from "node:test";
import assert from "node:assert/strict";
import {simulate} from "./simulation.mjs";
import {buildReferenceCandidate} from "./reference-candidate.mjs";
const samples=[{minute:0,absorbance:.014},{minute:64.55,absorbance:.081},{minute:97.3,absorbance:.189},{minute:110.3333333333,absorbance:.283},{minute:242.5166666667,absorbance:.348}];
test("irregular absorbance series uses first capture as zero",()=>{
 const r=simulate({scenario:"invalid",weight:1,wavelengthNm:610,samples:[...samples]},Date.UTC(2026,0,1));
 assert.ok(r.issues.some(x=>x.code==="WAVELENGTH_UNVERIFIED"));
 const q=simulate({scenario:"pending",weight:1,wavelengthNm:610,samples},Date.UTC(2026,0,1));
 const p=q.report.snapshot.payload.batches[0].pairs;
 assert.equal(p.length,5);assert.equal(p[0].elapsedMinutes,0);assert.equal(p[2].sampleNumber,3);
 assert.ok(Math.abs(p[1].velocityPerHour-.0623)<.0001);
 assert.ok(Math.abs(p[2].velocityPerHour-.1979)<.0001);
 assert.ok(Math.abs(p[3].velocityPerHour-.4327)<.0001);
 assert.ok(Math.abs(p[4].velocityPerHour-.0295)<.0001);
 assert.equal(q.steps[0].indicators.issued,0);assert.equal(q.steps[1].indicators.issued,0);
});
test("reference candidate rejects unvalidated history",()=>assert.throws(()=>buildReferenceCandidate([{batchId:1}],{productId:1,minimumLots:2,minutes:[0,10]})));
