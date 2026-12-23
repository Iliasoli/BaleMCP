import test from "node:test";
import assert from "node:assert/strict";
import {authorizeEventReply,checkAutoBudget,AUTO_HOUR,AUTO_DAY,checkWriteCooldown,checkAutoBackoff,nextAutoBackoff,autoFailureNeedsBackoff,AUTO_COOLDOWN_MS,MANUAL_COOLDOWN_MS,AUTO_BACKOFF_MS,EVENT_TICK_MS} from "../auto-reply.mjs";
import {imageDescriptor} from "../image-media.mjs";
const now=1797924000000;
const policy={send:true,autoReplies:true,eventMonitor:true,eventCallbackHost:"receiver.example.com",alias:"school",owner:"10",groupId:"100"};
const event={name:"bale.message.created",data:{alias:"school",messageRef:"5|"+now,text:"dot Hello"}};
const row={rid:"5",date:now,sender_uid:20,message:{text_message:{text:"dot Hello"}}};
const input={policy,event,delivered:true,row,text:"Hi",now};
test("local standing policy authorizes only an AI-labeled exact event reply",()=>{const x=authorizeEventReply(input);assert.equal(x.kind,"reply");assert.equal(x.messageRef,event.data.messageRef);assert.equal(x.text,"🤖 پاسخ خودکار: Hi");});
test("all local opt-ins and verified delivery required",()=>{for(const k of ["send","autoReplies","eventMonitor","eventCallbackHost"])assert.throws(()=>authorizeEventReply({...input,policy:{...policy,[k]:false}}));assert.throws(()=>authorizeEventReply({...input,delivered:false}));assert.throws(()=>authorizeEventReply({...input,event:{...event,data:{...event.data,alias:"other"}}}));});
test("reject own, changed, stale or mismatched messages and invalid text",()=>{for(const changed of [{row:{...row,sender_uid:10}},{row:{...row,rid:"6"}},{row:{...row,message:{text_message:{text:"changed"}}}},{now:now+300001},{now:now-1},{text:""},{text:"x".repeat(601)},{text:"\u0000"}])assert.throws(()=>authorizeEventReply({...input,...changed}));});
test("persistent duplicate and hourly/daily budgets fail closed",()=>{assert.throws(()=>checkAutoBudget([{at:now,autoEventHash:"x"}],"x",now));assert.throws(()=>checkAutoBudget(Array.from({length:AUTO_HOUR},(_,i)=>({at:now-i,autoEventHash:String(i)})),"new",now));assert.throws(()=>checkAutoBudget(Array.from({length:AUTO_DAY},(_,i)=>({at:now-7200000-i,autoEventHash:String(i)})),"new",now));assert.doesNotThrow(()=>checkAutoBudget([{at:now-90000000,autoEventHash:"old"}],"new",now));});

test("beta 2 increases bounded auto-reply throughput without changing manual cooldown",()=>{
 assert.equal(AUTO_HOUR,30);assert.equal(AUTO_DAY,100);assert.equal(AUTO_COOLDOWN_MS,10000);assert.equal(MANUAL_COOLDOWN_MS,30000);assert.equal(EVENT_TICK_MS,1000);
 const lastAuto=[{at:now,autoEventHash:"event"}],lastManual=[{at:now}];
 assert.throws(()=>checkWriteCooldown(lastAuto,now+9999,true));
 assert.doesNotThrow(()=>checkWriteCooldown(lastAuto,now+10000,true));
 assert.throws(()=>checkWriteCooldown(lastManual,now+10000,true));
 assert.throws(()=>checkWriteCooldown(lastAuto,now+10000,false));
 assert.doesNotThrow(()=>checkWriteCooldown(lastManual,now+30000,true));
});
test("persistent backoff blocks automatic writes until its deadline",()=>{
 assert.equal(AUTO_BACKOFF_MS,300000);
 const until=nextAutoBackoff(0,now);
 assert.equal(until,now+300000);
 assert.throws(()=>checkAutoBackoff(until,now+299999));
 assert.doesNotThrow(()=>checkAutoBackoff(until,now+300000));
 assert.equal(nextAutoBackoff(now+400000,now),now+400000);
});
test("upstream RPC/connection failures trigger conservative pause, local denials do not",()=>{
 for(const c of ["BALE_RPC_FAILED_SENDMESSAGE","BALE_RPC_FAILED_LOADHISTORY","BALE_CONNECTION_FAILED","BALE_RATE_LIMITED"])assert.equal(autoFailureNeedsBackoff(c),true);
 for(const c of ["WRITE_RATE_LIMIT","HOURLY_LIMIT","AUTO_REPLY_BUDGET","EVENT_EXPIRED","AUTO_REPLY_BACKOFF","EVENT_ALREADY_ANSWERED",null])assert.equal(autoFailureNeedsBackoff(c),false);
});

test("image events cannot authorize automatic replies",()=>{assert.throws(()=>authorizeEventReply({...input,event:{...event,data:{...event.data,image:{mimeType:"image/png",sizeBytes:30}}}}),/AUTO_REPLY_IMAGE_NOT_ENABLED/);});

test("channel events never authorize automatic replies even if their alias matches",()=>{assert.throws(()=>authorizeEventReply({...input,event:{...event,data:{...event.data,sourceKind:"channel"}}}),/CHANNEL_READ_ONLY/);});

test("private source cannot authorize automatic reply",()=>{assert.throws(()=>authorizeEventReply({...input,event:{...event,data:{...event.data,sourceKind:"private"}}}),/PRIVATE_CHAT_READ_ONLY/);});

const photoRow={...row,message:{document_message:{file_id:"71",access_hash:"123",file_size:60474,mime_type:"image/jpeg",caption:{text:"دات Question"}}}};
const photo=imageDescriptor(photoRow);
const photoEvent={...event,data:{...event.data,text:photo.caption,image:photo.meta},imageDigest:photo.digest,imageReadDigest:photo.digest};
const imageInput={...input,policy:{...policy,autoImageReplies:true,eventImages:true},row:photoRow,event:photoEvent};
test("opted-in exact retrieved image authorizes one ordinary labeled quoted text reply",()=>{
 assert.equal(authorizeEventReply(imageInput).text,"🤖 پاسخ خودکار: Hi");
});
test("image reply requires independent opt-in and successful retrieval of the same digest",()=>{
 for(const k of ["autoImageReplies","eventImages"])assert.throws(()=>authorizeEventReply({...imageInput,policy:{...imageInput.policy,[k]:false}}),/AUTO_REPLY_IMAGE_NOT_ENABLED/);
 assert.throws(()=>authorizeEventReply({...imageInput,event:{...photoEvent,imageReadDigest:undefined}}),/AUTO_REPLY_IMAGE_NOT_READ/);
 assert.throws(()=>authorizeEventReply({...imageInput,event:{...photoEvent,imageReadDigest:"wrong"}}),/AUTO_REPLY_IMAGE_NOT_READ/);
});
test("image replies reject changed file, caption, metadata, source and undelivered event",()=>{
 for(const change of [{file_id:"72"},{caption:{text:"Changed"}},{file_size:60475}]){
  assert.throws(()=>authorizeEventReply({...imageInput,row:{...photoRow,message:{document_message:{...photoRow.message.document_message,...change}}}}),/EVENT_CONTENT_CHANGED/);
 }
 assert.throws(()=>authorizeEventReply({...imageInput,delivered:false}),/EVENT_NOT_DELIVERED/);
 for(const sourceKind of ["channel","private"])assert.throws(()=>authorizeEventReply({...imageInput,event:{...photoEvent,data:{...photoEvent.data,sourceKind}}}),/READ_ONLY/);
 assert.throws(()=>authorizeEventReply({...imageInput,now:now+300001}),/EVENT_EXPIRED/);
});

test("ordinary chatter is denied even when the event claims a trigger",()=>{
 const ordinary={...row,message:{text_message:{text:"Hello"}}};
 assert.throws(()=>authorizeEventReply({...input,row:ordinary,event:{...event,data:{...event.data,text:"Hello",replyTrigger:"name"}}}),/AUTO_REPLY_NOT_ADDRESSED/);
});
test("exact same-group quote of account owner authorizes a reply without the name",()=>{
 const q={quoted_peer:{type:2,id:100},message_id:{value:"-6"},message_date:now-1000};
 const ordinary={...row,quoted_message:q,message:{text_message:{text:"Thanks"}}};
 const incoming={...input,row:ordinary,event:{...event,data:{...event.data,text:"Thanks"}},quotedRow:{rid:"-6",date:now-1000,sender_uid:10}};
 assert.equal(authorizeEventReply(incoming).kind,"reply");
 for(const quotedRow of [null,{...incoming.quotedRow,sender_uid:21},{...incoming.quotedRow,rid:"7"},{...incoming.quotedRow,date:now-999}]){
  assert.throws(()=>authorizeEventReply({...incoming,quotedRow}),/AUTO_REPLY_NOT_ADDRESSED/);
 }
 assert.throws(()=>authorizeEventReply({...incoming,row:{...ordinary,quoted_message:{...q,quoted_peer:{type:2,id:101}}}}),/AUTO_REPLY_NOT_ADDRESSED/);
});
test("unaddressed retrieved photo does not authorize an automatic reply",()=>{
 const ordinary={...photoRow,message:{document_message:{...photoRow.message.document_message,caption:{text:"A photo"}}}};
 const d=imageDescriptor(ordinary);
 assert.throws(()=>authorizeEventReply({...imageInput,row:ordinary,event:{...photoEvent,data:{...photoEvent.data,text:d.caption},imageDigest:d.digest,imageReadDigest:d.digest}}),/AUTO_REPLY_NOT_ADDRESSED/);
});
