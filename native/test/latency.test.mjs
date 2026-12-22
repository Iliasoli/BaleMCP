import test from "node:test";
import assert from "node:assert/strict";
import {LatencyTrace} from "../latency.mjs";
test("separates native, webhook, external host, queue and send timing",()=>{
 let now=1000;const t=new LatencyTrace(()=>now),id="evt_test";t.receive(id,900);
 now=1100;t.mark(id,"verifyStartedAt");now=1200;t.mark(id,"verifiedAt");t.mark(id,"webhookQueuedAt");
 now=1300;t.webhookStart(id);now=1500;t.webhookEnd(id,200);now=35000;const a=t.beginReply(id);
 now=36000;t.stage(a,"startedAt");now=36500;t.stage(a,"sendStartedAt");now=38000;t.stage(a,"sendFinishedAt");t.finish(a,"sent_verified");
 const r=t.status().events[0];assert.equal(r.durationsMs.sourceToReceive,100);assert.equal(r.durationsMs.verification,100);assert.equal(r.durationsMs.firstPostToAck,200);
 assert.deepEqual(r.replies[0].durationsMs,{webhookAckToTool:33500,serverQueue:1000,preSend:500,sendAndVerify:1500,toolTotal:3000,receiveToVerifiedSend:37000,sourceToVerifiedSend:37100});
});
test("bounded retention, known events only, no false verified send",()=>{
 let now=1000;const t=new LatencyTrace(()=>now);assert.equal(t.beginReply("unknown"),null);
 for(let i=0;i<101;i++)t.receive("e"+i,now);assert.equal(t.rows.size,100);assert.equal(t.status().events.length,10);
 for(let i=0;i<4;i++){const a=t.beginReply("e100");t.finish(a,"AUTO_REPLY_BUDGET");}
 const r=t.status().events[0];assert.equal(r.replies.length,3);assert.equal(r.replies[0].durationsMs.receiveToVerifiedSend,null);assert.equal(r.replies[0].outcome,"AUTO_REPLY_BUDGET");
 now+=900001;assert.equal(t.status().events.length,0);
});
test("retry timing and early tool arrival are represented without invented delays",()=>{
 let now=1000;const t=new LatencyTrace(()=>now);t.receive("e",now);t.webhookStart("e");now=1100;t.webhookEnd("e",503);
 now=5100;t.webhookStart("e");now=5200;const a=t.beginReply("e");now=5300;t.webhookEnd("e",200);t.finish(a,"private arbitrary message");
 const r=t.status().events[0];assert.equal(r.webhookAttempts,2);assert.equal(r.durationsMs.firstPostToAck,4300);assert.equal(r.replies[0].durationsMs.webhookAckToTool,-100);assert.equal(r.replies[0].outcome,"not_verified");
});
