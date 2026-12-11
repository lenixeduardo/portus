import test from "node:test";
import assert from "node:assert/strict";
import {scopeKey,buildStageReferences,stageForecasts} from "./stage-reference.mjs";
test("scope includes product stage and wavelength",()=>{assert.equal(new Set([scopeKey(1,1,610),scopeKey(1,2,610),scopeKey(1,1,430),scopeKey(2,1,610)]).size,4)});
test("unassigned history cannot approve stage profiles",()=>{assert.deepEqual(buildStageReferences([{productId:"1",stageNumber:null,wavelengthNm:610}],"2026-12-10T00:00:00Z"),[])});
test("other stages and products cannot forecast",()=>{assert.deepEqual(stageForecasts([{productId:"1",currentStage:2}],[{productId:"1",stageNumber:1},{productId:"2",stageNumber:2}],"2026-12-10T00:00:00Z"),[])});

import {attendance} from "./lifecycle.mjs";
test("attendance rejects another stage or wavelength",()=>{const a={batch_id:"1",product_id:"2",stage_number:2,wavelength_nm:"610",issued_at:"2026-12-10T00:00:00Z",scheduled_at:"2026-12-10T00:01:00Z",tolerance_minutes:2};const p={batchId:"1",productId:"2",colorReadingId:"3",colorAt:"2026-12-10T00:02:00Z",stageNumber:2,wavelengthNm:610};assert.equal(attendance(a,[{...p,stageNumber:1},{...p,wavelengthNm:430}],"2026-12-10T00:03:00Z"),null);assert.equal(attendance(a,[p],"2026-12-10T00:03:00Z").readingId,"3")});

const referenceNow = "2026-12-10T00:00:00Z";

function referenceLots(wavelengths, quantity, { productId = "1", stageNumber = 2 } = {}) {
  return Array.from({ length: quantity }, (_, lot) => {
    const batchId = [productId, stageNumber, wavelengths.join("-"), lot].join(":");
    return wavelengths.flatMap((wavelengthNm, sample) => {
      const capturedAt = Date.parse(referenceNow) + (lot * 60 + sample * 10) * 60_000;
      const common = { batchId, productId, productCode: "P" + productId, stageNumber,
        stationId: "5", sessionStatus: "completed", sector: "PRODUCTION", sessionId: batchId };
      return [
        { ...common, id: batchId + ":w" + sample, equipmentId: "7", value: "100",
          capturedAt: new Date(capturedAt).toISOString() },
        { ...common, id: batchId + ":c" + sample, equipmentId: "8", wavelengthEquipmentId: "8",
          wavelengthNm, value: String((20 + sample * 10 + lot) / 100),
          capturedAt: new Date(capturedAt + 60_000).toISOString() },
      ];
    });
  }).flat();
}

test("each eligible wavelength keeps its reference when another wavelength has more lots", () => {
  const lots610 = referenceLots([610, 610, 610], 4);
  const lots430 = referenceLots([430, 430, 430], 3);
  const otherStage = referenceLots([430, 430, 430], 2, { stageNumber: 3 });
  const otherProduct = referenceLots([430, 430, 430], 2, { productId: "2" });
  const all = new Map(buildStageReferences([...lots610, ...lots430, ...otherStage, ...otherProduct], referenceNow)
    .map(entry => [entry.key, entry]));
  for (const [wavelength, lots, count] of [[610, lots610, 4], [430, lots430, 3]]) {
    const entry = all.get(scopeKey("1", 2, wavelength));
    const alone = buildStageReferences(lots, referenceNow)[0];
    assert.ok(alone.profile, "each wavelength must qualify on its own");
    assert.ok(entry.profile, `${wavelength} nm must still qualify in combined history`);
    assert.deepEqual(entry.profile.sourceBatchIds, alone.profile.sourceBatchIds);
    assert.equal(entry.profile.sourceFingerprint, alone.profile.sourceFingerprint);
    assert.equal(entry.diagnostic.compatibleLots, count);
  }
  assert.equal(all.get(scopeKey("1", 3, 430)).profile, null);
  assert.equal(all.get(scopeKey("2", 2, 430)).profile, null);
});

test("mixed-wavelength lots are not turned into eligible evidence by per-wavelength selection", () => {
  const independent = referenceLots([610, 610, 610], 3);
  const mixed = referenceLots([430, 430, 430, 610, 610, 610], 3);
  const result = buildStageReferences([...independent, ...mixed], referenceNow);
  assert.equal(result.find(x => x.wavelengthNm === 610).profile.sourceBatchIds.length, 3);
  const scope430 = result.find(x => x.wavelengthNm === 430);
  assert.equal(scope430.profile, null);
  assert.equal(scope430.diagnostic.rejections.INVALID_WAVELENGTH, 3);
});
