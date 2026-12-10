import test from "node:test";
import assert from "node:assert/strict";
import {scopeKey,buildStageReferences,stageForecasts} from "./stage-reference.mjs";
test("scope includes product stage and wavelength",()=>{assert.equal(new Set([scopeKey(1,1,610),scopeKey(1,2,610),scopeKey(1,1,430),scopeKey(2,1,610)]).size,4)});
test("unassigned history cannot approve stage profiles",()=>{assert.deepEqual(buildStageReferences([{productId:"1",stageNumber:null,wavelengthNm:610}],"2026-12-10T00:00:00Z"),[])});
test("other stages and products cannot forecast",()=>{assert.deepEqual(stageForecasts([{productId:"1",currentStage:2}],[{productId:"1",stageNumber:1},{productId:"2",stageNumber:2}],"2026-12-10T00:00:00Z"),[])});
