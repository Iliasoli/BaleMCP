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

test("diagnostics separate image tools, host gaps, server queue and native wire time",()=>{
 let now=1000;const t=new LatencyTrace(()=>now),id="evt_test";t.receive(id,900,"group");
 now=1100;t.verificationStart(id);now=1200;t.verificationEnd(id,"verified");t.mark(id,"verifiedAt");t.eventStage(id,"replyTrigger","name");
 now=1300;t.webhookStart(id);now=1400;t.webhookEnd(id,200);
 now=2400;const image=t.callStart("bale_read_event_image",id);now=2500;t.span(image,"startedAt");now=3000;t.spanEnd(image,"ok");
 now=6000;const reply=t.beginReply(id);now=6500;t.stage(reply,"startedAt");
 const rpc=t.rpcStart("LoadHistory");now=6600;t.span(rpc,"startedAt");now=7300;t.span(rpc,"wireStartedAt");now=7500;t.span(rpc,"wireFinishedAt");t.spanEnd(rpc,"ok");
 t.stage(reply,"sendStartedAt");now=8000;t.stage(reply,"sendFinishedAt");t.finish(reply,"sent_verified");
 const x=t.status(),r=x.events[0];assert.equal(r.analysis.phasesMs.hostUnobservedGap,1000);assert.equal(r.analysis.phasesMs.imageTool,600);assert.equal(r.analysis.phasesMs.afterImageUnobservedGap,3000);assert.equal(r.analysis.phasesMs.replyServerQueue,500);assert.equal(r.analysis.hostGapIsNotThinkingTime,true);
 assert.equal(x.diagnostics.rpcs.LoadHistory.wire.p95Ms,200);assert.equal(x.diagnostics.rpcs.LoadHistory.connectionAndPacing.p50Ms,700);
 assert.equal(x.diagnostics.tools.bale_read_event_image.queue.p50Ms,100);assert.equal(r.analysis.largestObservedPhase,"afterImageUnobservedGap");
});
test("no-reply, failed webhook, and early arrival do not invent model timing",()=>{
 let now=1000;const t=new LatencyTrace(()=>now);
 t.receive("a",1200);t.eventStage("a","replyTrigger","none");assert.equal(t.status().events[0].analysis.state,"not_addressed");assert.equal(t.status().events[0].analysis.phasesMs.nativeArrival,null);
 t.receive("b",now);t.webhookStart("b");now=2000;t.webhookEnd("b",503);t.eventStage("b","webhookOutcome","retry_scheduled");assert.equal(t.status().events[0].analysis.state,"retry_scheduled");
 now=3000;t.webhookStart("b");const reply=t.beginReply("b");now=3100;t.webhookEnd("b",200);t.finish(reply,"EVENT_NOT_DELIVERED");const x=t.status().events[0];assert.equal(x.analysis.phasesMs.hostUnobservedGap,null);assert.equal(x.analysis.state,"EVENT_NOT_DELIVERED");
});
test("span retention is bounded, no arguments or payloads are retained",()=>{
 let now=1000;const t=new LatencyTrace(()=>now);for(let i=0;i<205;i++){const a=t.rpcStart("LoadHistory");t.span(a,"startedAt");now++;t.spanEnd(a,"ok");}
 assert.equal(t.rpcs.length,200);assert.equal(t.status().diagnostics.rpcs.LoadHistory.count,200);
 const a=t.callStart("unknown_tool");t.spanEnd(a,"a private sentence with spaces");assert.equal(a.outcome,"unknown");
 assert.equal(t.status().diagnostics.recentTools[0].outcome,"unknown");now+=900001;assert.equal(t.status().diagnostics.recentRpcs.length,0);
});

test("edit recovery traces record only bounded stage and count, not text or tokens",()=>{
 let now=1000;const t=new LatencyTrace(()=>now);t.receive("e",now);
 const a=t.beginReply("e");now+=10;t.editRecovery(a,"refresh_required",1);t.finish(a,"EVENT_CONTENT_CHANGED");
 const b=t.beginReply("e");now+=50;t.editRecovery(b,"revision_verified",1);t.finish(b,"sent_verified");
 const r=t.status().events[0];assert.deepEqual(r.replies[0].editRecovery,{outcome:"refresh_required",refreshNumber:1,at:1010});assert.equal(r.replies[1].outcome,"sent_verified");
 t.editRecovery(b,"private message",3);assert.equal(b.editRecovery.outcome,"revision_verified");
});
