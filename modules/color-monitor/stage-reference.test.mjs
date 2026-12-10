import test from "node:test";
import assert from "node:assert/strict";
import {scopeKey,buildStageReferences,stageForecasts} from "./stage-reference.mjs";
test("scope includes product stage and wavelength",()=>{assert.equal(new Set([scopeKey(1,1,610),scopeKey(1,2,610),scopeKey(1,1,430),scopeKey(2,1,610)]).size,4)});
test("unassigned history cannot approve stage profiles",()=>{assert.deepEqual(buildStageReferences([{productId:"1",stageNumber:null,wavelengthNm:610}],"2026-12-10T00:00:00Z"),[])});
test("other stages and products cannot forecast",()=>{assert.deepEqual(stageForecasts([{productId:"1",currentStage:2}],[{productId:"1",stageNumber:1},{productId:"2",stageNumber:2}],"2026-12-10T00:00:00Z"),[])});

import {attendance} from "./lifecycle.mjs";
test("attendance rejects another stage or wavelength",()=>{const a={batch_id:"1",product_id:"2",stage_number:2,wavelength_nm:"610",issued_at:"2026-12-10T00:00:00Z",scheduled_at:"2026-12-10T00:01:00Z",tolerance_minutes:2};const p={batchId:"1",productId:"2",colorReadingId:"3",colorAt:"2026-12-10T00:02:00Z",stageNumber:2,wavelengthNm:610};assert.equal(attendance(a,[{...p,stageNumber:1},{...p,wavelengthNm:430}],"2026-12-10T00:03:00Z"),null);assert.equal(attendance(a,[p],"2026-12-10T00:03:00Z").readingId,"3")});
