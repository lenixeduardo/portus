import test from "node:test";
import assert from "node:assert/strict";
import {simulate} from "./simulation.mjs";
const input={scenario:"normal",weight:1.25,wavelengthNm:610,samples:[{minute:0,absorbance:.16},{minute:10,absorbance:.24},{minute:20,absorbance:.32}]};
const start=Date.UTC(2026,0,1);
test("uses engine and lifecycle with isolated synthetic captures",()=>{
 const s=simulate(input,start);assert.equal(s.synthetic,true);assert.ok(s.report.snapshot.payload.batches[0].pairs.length>=2);assert.ok(s.report.history.length);assert.ok(s.report.indicators.attended>=1);
});
test("overdue alarm",()=>{const s=simulate({...input,scenario:"pending"},start);assert.ok(s.report.indicators.pending>=1);assert.ok(s.report.indicators.overdue>=1)});
test("late attendance",()=>assert.ok(simulate({...input,scenario:"late"},start).report.indicators.late>=1));
test("invalid wavelength",()=>assert.ok(simulate({...input,scenario:"invalid"},start).issues.some(i=>i.code==="WAVELENGTH_UNVERIFIED")));
test("rejects bad input",()=>assert.throws(()=>simulate({...input,weight:0},start)));

test("simulation preserves separate operators",()=>{const s=simulate(input,start);const pairs=s.report.snapshot.payload.batches[0].pairs;assert.ok(pairs.length>0);assert.ok(pairs.every(p=>p.weightOperatorId==="1"&&p.colorOperatorId==="2"));});
