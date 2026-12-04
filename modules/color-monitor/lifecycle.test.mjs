import test from "node:test";import assert from "node:assert/strict";import {attendance,summarize,evidenceKey} from "./lifecycle.mjs";
const a={batch_id:"7",product_id:"2",scheduled_at:"2026-01-01T00:00:00Z",issued_at:"2026-01-01T00:01:00Z",baseline_reading_id:"1",baseline_at:"2026-01-01T00:00:00Z",tolerance_minutes:2};
const p=(id,m,batchId="7")=>({batchId,productId:"2",colorReadingId:String(id),colorAt:"2026-01-01T00:0"+m+":00Z"});
test("first valid reading after issuance, not another lot or historical sample",()=>{const r=attendance(a,[p(4,4),p(2,2,"8"),p(1,0),p(3,3)],"2026-01-01T00:05:00Z");assert.equal(r.readingId,"3");assert.equal(r.delaySeconds,180);assert.equal(r.late,true)});
test("no attendance inferred from disappearance or prior sample",()=>assert.equal(attendance(a,[p(1,0),p(2,1)],"2026-01-01T00:05:00Z"),null));
test("indicators retain outstanding alarms",()=>assert.deepEqual(summarize([a,{...a,captured_at:p(3,3).colorAt,delay_seconds:180,late:true}],"2026-01-01T00:05:00Z"),{issued:2,attended:1,pending:1,overdue:1,late:1,meanDelaySeconds:180}));
test("prediction fingerprint stable across clock-only change",()=>{const b={pairs:[p(1,0)],forecast:{model:"v2",nextAnalysisAt:a.scheduled_at,status:"MONITORING"}};assert.equal(evidenceKey(b),evidenceKey({...b,forecast:{...b.forecast,status:"ALARM_DUE"}}))});
