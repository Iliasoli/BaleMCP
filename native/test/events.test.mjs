import test from "node:test";
import assert from "node:assert/strict";
import {EventMonitor,eventDefinition} from "../events.mjs";
import {LatencyTrace} from "../latency.mjs";
const now=1797924000000,policy={groupId:"100",owner:"10",alias:"school"};
const row=(rid="5",sender_uid=20,date=now)=>({rid,date,sender_uid,message:{text_message:{text:"Hello"}}});
const update=(r=row(),peer={type:2,id:100})=>({update:{composed_update:{message:{...r,peer}}}});
const make=()=>new EventMonitor(policy,{now:()=>now,hash:s=>s});
function backend(r=row()){return {ready:true,group:async()=>({id:"100"}),target:async()=>({row:r,names:new Map([["20","Test"]])})};}
test("verified event with stable id and payload",async()=>{const m=make();m.ingest(update());await m.flush(backend());const e=m.recent().events[0];assert.equal(e.name,eventDefinition.name);assert.equal(e.data.text,"Hello");assert.equal(e.data.alias,"school");assert.equal(e.data.messageRef,"5|"+now);assert.equal(e.data.senderName,"Test");assert.equal(m.status().verified,1);});
test("reject other groups, private chats, self and old messages",()=>{const m=make();for(const x of [update(row(),{type:2,id:101}),update(row(),{type:1,id:100}),update(row("6",10)),update(row("7",20,now-1)),{}])m.ingest(x);assert.equal(m.pending.size,0);});
test("deduplicate native updates before and after verification",async()=>{const m=make();m.ingest(update());m.ingest(update());await m.flush(backend());m.ingest(update());await m.flush(backend());assert.equal(m.status().verified,1);});
test("reject mismatched history and unverified group",async()=>{const m=make();m.ingest(update());await m.flush(backend(row("8")));assert.equal(m.recent().events.length,0);m.ingest(update());await m.flush({...backend(),group:async()=>({id:"999"})});assert.equal(m.recent().events.length,0);assert.equal(m.status().errors,1);});
test("bounded buffer and stop clears memory",()=>{const m=make();for(let i=1;i<=110;i++)m.ingest(update(row(String(i))));assert.equal(m.pending.size,100);assert.equal(m.status().dropped,10);m.stop();m.ingest(update());assert.equal(m.pending.size,0);assert.equal(m.status().enabled,false);});
test("retention prunes events and queued candidates",async()=>{let clock=now;const m=new EventMonitor(policy,{now:()=>clock,hash:s=>s});m.ingest(update());await m.flush(backend());m.ingest(update(row("6")));clock+=16*60*1000;assert.equal(m.recent().events.length,0);assert.equal(m.status().pending,0);});
test("no text event for nontext or own history message",async()=>{const m=make();m.ingest(update());await m.flush(backend({...row(),message:{}}));m.ingest(update());await m.flush(backend(row("5",10)));assert.equal(m.recent().events.length,0);});

test("opted-in images emit bounded metadata without serializing credentials or bytes",async()=>{
 const p={...policy,eventImages:true};const m=new EventMonitor(p,{now:()=>now,hash:s=>s});
 const photo={...row(),message:{document_message:{file_id:"71",access_hash:"922337203685477580",file_size:999999,mime_type:"image/png",caption:{text:"Class schedule"}}}};
 m.ingest(update(photo));await m.flush(backend(photo));const e=m.recent().events[0];
 assert.deepEqual(e.data.image,{mimeType:"image/png",sizeBytes:999999});assert.equal(e.data.text,"Class schedule");
 assert.ok(e.imageDigest);assert.ok(!JSON.stringify(e).includes("922337203685477580"));assert.ok(!JSON.stringify(e).includes("imageDigest"));
});
test("image events are off by default and skip files at the exclusive size boundary",async()=>{
 for(const [enabled,size] of [[false,100],[true,1000000],[true,1000001]]){const m=new EventMonitor({...policy,eventImages:enabled},{now:()=>now,hash:s=>s});
 const photo={...row(),message:{document_message:{file_id:"71",access_hash:"123",file_size:size,mime_type:"image/png"}}};
 m.ingest(update(photo));await m.flush(backend(photo));assert.equal(m.recent().events.length,0);}
});

test("channel events accept anonymous posts and preserve source separation",async()=>{const p={...policy,alias:"news",groupId:"200",channelOnly:true};const m=new EventMonitor(p,{now:()=>now,hash:s=>s});const post={...row(),sender_uid:0};m.ingest(update(post,{type:2,id:100}));assert.equal(m.pending.size,0);m.ingest(update(post,{type:2,id:200}));await m.flush({...backend(post),group:async()=>({id:"200"})});const e=m.recent().events[0];assert.equal(e.data.alias,"news");assert.equal(e.data.sourceKind,"channel");assert.equal(e.data.contentKind,"text");assert.equal(e.data.senderName,null);assert.equal(e.data.text,"Hello");});
test("channel attachment produces a notification without exposing file bytes or credentials",async()=>{const m=new EventMonitor({...policy,channelOnly:true,eventImages:false},{now:()=>now,hash:s=>s});const post={...row(),sender_uid:0,message:{document_message:{file_id:"71",access_hash:"12345",file_size:100,mime_type:"image/png",ext:{document_ex_photo:{w:1,h:1}}}}};m.ingest(update(post));await m.flush(backend(post));const e=m.recent().events[0];assert.equal(e.data.contentKind,"photo");assert.equal(e.data.sourceKind,"channel");assert.equal(e.data.image,undefined);assert.ok(!JSON.stringify(e).includes("12345"));});

test("opted-in channel image events preserve anonymous posts and scoped image metadata",async()=>{const m=new EventMonitor({...policy,alias:"schoolchannel",channelOnly:true,eventImages:true},{now:()=>now,hash:s=>s});const post={...row(),sender_uid:0,message:{document_message:{file_id:"71",access_hash:"12345",file_size:100,mime_type:"image/png",caption:{text:"Schedule"}}}};m.ingest(update(post));await m.flush(backend(post));const e=m.recent().events[0];assert.equal(e.data.alias,"schoolchannel");assert.equal(e.data.sourceKind,"channel");assert.equal(e.data.text,"Schedule");assert.deepEqual(e.data.image,{mimeType:"image/png",sizeBytes:100});assert.ok(e.imageDigest);assert.ok(!JSON.stringify(e).includes("12345"));});

test("private notifications require exact personal peer and incoming sender, never outgoing or unrelated messages",async()=>{
 const p={...policy,alias:"friend",groupId:"20",privateOnly:true,eventImages:false};const m=new EventMonitor(p,{now:()=>now,hash:s=>s});
 for(const x of [update(row(),{type:2,id:20}),update(row(),{type:1,id:21}),update(row("5",10),{type:1,id:20}),update(row("5",21),{type:1,id:20})])m.ingest(x);
 assert.equal(m.pending.size,0);
 m.ingest(update(row(),{type:1,id:20}));await m.flush({...backend(),group:async()=>({id:"20"})});const e=m.recent().events[0];
 assert.equal(e.data.sourceKind,"private");assert.equal(e.data.alias,"friend");assert.equal(e.data.text,"Hello");assert.equal(e.data.senderName,null);assert.equal(e.data.image,undefined);
 assert.notEqual(e.eventId,new EventMonitor({...policy,groupId:"20"},{hash:s=>s}).eventId(e.data.messageRef));
});
test("private history verification rejects a different sender",async()=>{
 const m=new EventMonitor({...policy,groupId:"20",privateOnly:true},{now:()=>now,hash:s=>s});
 m.ingest(update(row(),{type:1,id:20}));await m.flush({...backend(row("5",21)),group:async()=>({id:"20"})});assert.equal(m.recent().events.length,0);
});

test("signed JPEG file ID verifies and emits image metadata for a small incoming group photo",async()=>{
 const trace=new LatencyTrace(()=>now),m=new EventMonitor({...policy,eventImages:true},{now:()=>now,hash:s=>s,trace});
 const photo={...row(),message:{document_message:{file_id:"-1234567890123456789",access_hash:"123",file_size:60474,mime_type:"image/jpeg"}}};
 let delivered=0;m.onEvent=()=>delivered++;
 m.ingest(update(photo));await m.flush(backend(photo));
 assert.equal(delivered,1);assert.deepEqual(m.recent().events[0].data.image,{mimeType:"image/jpeg",sizeBytes:60474});
 assert.equal(trace.status().events[0].imageOutcome,"eligible");assert.equal(trace.status().events[0].verificationOutcome,"verified");
});
test("ineligible image leaves a content-free rejection reason without emitting an event",async()=>{
 const trace=new LatencyTrace(()=>now),m=new EventMonitor({...policy,eventImages:true},{now:()=>now,hash:s=>s,trace});
 const photo={...row(),message:{document_message:{file_id:"0",access_hash:"123",file_size:60474,mime_type:"image/jpeg"}}};
 m.ingest(update(photo));await m.flush(backend(photo));
 assert.equal(m.recent().events.length,0);assert.equal(trace.status().events[0].imageOutcome,"invalid_file_id");assert.equal(trace.status().events[0].verificationOutcome,"unsupported_or_ineligible_content");
});

test("temporary history miss retries only the originally observed exact event",async()=>{
 let clock=now,attempts=0;const m=new EventMonitor(policy,{now:()=>clock,hash:s=>s});
 m.ingest(update());const b={...backend(),target:async()=>{attempts++;if(attempts===1)throw Object.assign(new Error("missing"),{code:"MESSAGE_NOT_FOUND_IN_GROUP"});return {row:row(),names:new Map()};}};
 await m.flush(b);assert.equal(m.status().retrying,1);assert.equal(m.status().dropped,0);
 await m.flush(b);assert.equal(attempts,1);clock+=1000;await m.flush(b);assert.equal(attempts,2);assert.equal(m.status().verified,1);assert.equal(m.status().pending,0);
});
test("shared reconnect backoff skips monitor access without inflating error counters",async()=>{
 const m=make();m.ingest(update());let calls=0;
 await m.flush({...backend(),canAttempt:()=>false,group:async()=>{calls++;throw Error("unexpected");}});
 assert.equal(calls,0);assert.equal(m.status().pending,1);assert.equal(m.status().errors,0);
});
test("history verification retries are finite and never authorize a missing message",async()=>{
 let clock=now,attempts=0;const m=new EventMonitor(policy,{now:()=>clock,hash:s=>s});m.ingest(update());
 const b={...backend(),target:async()=>{attempts++;throw Object.assign(new Error("missing"),{code:"MESSAGE_NOT_FOUND_IN_GROUP"});}};
 for(let i=0;i<5;i++){await m.flush(b);clock+=8000;}
 assert.equal(attempts,4);assert.equal(m.status().dropped,1);assert.equal(m.status().verified,0);assert.equal(m.status().pending,0);
});

test("healthy idle monitors never scan dialogs; one primary reconnect and events drive access",async()=>{
 let clock=now,calls=0,ready=false;const m=new EventMonitor(policy,{now:()=>clock,hash:s=>s});
 const secondary=new EventMonitor({...policy,alias:"news",groupId:"200",channelOnly:true},{now:()=>clock,connectWhenIdle:false});
 const b={get ready(){return ready;},group:async()=>{calls++;ready=true;return {id:"100"};},target:async()=>({row:row("6",20,clock),names:new Map()})};
 await secondary.flush(b);assert.equal(calls,0);
 await m.flush(b);assert.equal(calls,1);
 for(let i=0;i<12;i++){clock+=300000;await m.flush(b);await secondary.flush(b);}assert.equal(calls,1);
 m.ingest(update(row("6",20,clock)));await m.flush(b);assert.equal(calls,2);assert.equal(m.status().verified,1);
 ready=false;await secondary.flush(b);assert.equal(calls,2);
 await m.flush(b);assert.equal(calls,3);
});
 
test("group notifications expose replyTrigger without filtering ordinary messages",async()=>{
 const m=make();m.ingest(update());await m.flush(backend());
 assert.equal(m.recent().events[0].data.replyTrigger,"none");
 const named={...row("6"),message:{text_message:{text:"سلام دات"}}};
 m.ingest(update(named));await m.flush(backend(named));
 assert.equal(m.recent().events[0].data.replyTrigger,"name");
 const quoted={...row("7"),quoted_message:{quoted_peer:{type:2,id:100},message_id:{value:"8"},message_date:now-1000}};
 const b={...backend(quoted),target:async(g,ref)=>({row:ref==="8|"+(now-1000)?row("8",10,now-1000):quoted,names:new Map()})};
 m.ingest(update(quoted));await m.flush(b);
 assert.equal(m.recent().events[0].data.replyTrigger,"reply_to_account");
 assert.deepEqual(eventDefinition.payloadSchema.properties.replyTrigger.enum,["name","reply_to_account","none"]);
});
test("channel and private notifications never get a group reply trigger",async()=>{
 for(const extra of [{channelOnly:true},{privateOnly:true,groupId:"20"}]){
  const m=new EventMonitor({...policy,...extra},{now:()=>now,hash:s=>s});
  const named={...row(),message:{text_message:{text:"dot"}}};
  const peer=extra.privateOnly?{type:1,id:20}:{type:2,id:100};
  m.ingest(update(named,peer));
  await m.flush({...backend(named),group:async()=>({id:extra.groupId??policy.groupId})});
  assert.equal(m.recent().events[0].data.replyTrigger,undefined);
 }
});

test("known transient dialog invalidation backs off briefly and retries only after deadline",async()=>{
 let clock=now,calls=0;const trace=new LatencyTrace(()=>clock),m=new EventMonitor(policy,{now:()=>clock,hash:s=>s,trace});
 m.ingest(update());const b={...backend(),group:async()=>{if(++calls===1)throw Object.assign(Error("sensitive details"),{code:"DIALOG_SCAN_INVALIDATED"});return {id:"100"};}};
 await m.flush(b);assert.equal(calls,1);assert.equal(m.status().lastAccessFailure.code,"DIALOG_SCAN_INVALIDATED");assert.equal(m.status().lastAccessFailure.retryAt,now+5000);
 clock+=4999;await m.flush(b);assert.equal(calls,1);clock++;await m.flush(b);
 assert.equal(calls,2);assert.equal(m.status().verified,1);assert.equal(m.status().accessFailures,0);assert.equal(m.status().nextAccessAt,null);
 const r=trace.status().events[0];assert.equal(r.accessAttempts.length,2);assert.equal(r.analysis.accessFailure.outcome,"DIALOG_SCAN_INVALIDATED");assert.equal(r.analysis.phasesMs.nativeQueue,5000);assert.ok(!JSON.stringify(r).includes("sensitive details"));
});
test("shared cooldown or local budget deadline cannot be shortened by monitor recovery",async()=>{
 let clock=now,calls=0,allowed=true;const m=new EventMonitor(policy,{now:()=>clock,hash:s=>s});
 m.ingest(update());const b={...backend(),canAttempt:()=>allowed,retryDeadline:()=>now+120000,group:async()=>{calls++;allowed=false;throw Object.assign(Error(),{code:"BALE_LOCAL_RPC_BUDGET"});}};
 await m.flush(b);assert.equal(m.status().lastAccessFailure.retryAt,now+120000);
 clock+=119999;await m.flush(b);assert.equal(calls,1);allowed=true;await m.flush(b);assert.equal(calls,1);
 clock++;await m.flush(b);assert.equal(calls,2);
});
test("unverified group and arbitrary errors retain the long fail-closed access backoff",async()=>{
 for(const error of [Object.assign(Error("private data"),{code:"GROUP_NOT_FOUND_OR_NOT_VERIFIED"}),Object.assign(Error("private data"),{code:"secret_token"})]){
  let clock=now,calls=0;const m=new EventMonitor(policy,{now:()=>clock,hash:s=>s});m.ingest(update());
  const b={...backend(),group:async()=>{calls++;throw error;}};await m.flush(b);
  assert.equal(m.status().lastAccessFailure.transient,false);assert.equal(m.status().lastAccessFailure.retryAt,now+120000);
  clock+=60000;await m.flush(b);assert.equal(calls,1);assert.ok(!JSON.stringify(m.status()).includes("secret_token"));
 }
});
test("terminal history misses and unsupported media do not restart verification on duplicate updates",async()=>{
 let clock=now,calls=0;const trace=new LatencyTrace(()=>clock),m=new EventMonitor(policy,{now:()=>clock,hash:s=>s,trace});
 m.ingest(update());const b={...backend(),target:async()=>{calls++;throw Object.assign(Error(),{code:"MESSAGE_NOT_FOUND_IN_GROUP"});}};
 for(let i=0;i<4;i++){await m.flush(b);clock+=8000;}
 m.ingest(update());await m.flush(b);assert.equal(calls,4);assert.equal(m.status().pending,0);assert.equal(m.status().verified,0);
 const photo={...row("6",20,clock),message:{document_message:{mime_type:"image/gif",ext:{document_ex_gif:{}}}}};
 m.ingest(update(photo));await m.flush(backend(photo));m.ingest(update(photo));assert.equal(m.status().pending,0);
 assert.equal(trace.status().events[0].contentKind,"gif");assert.equal(trace.status().events[0].verificationOutcome,"unsupported_or_ineligible_content");
});

test("verified group text carries internal immutable revision binding but webhook payload does not",async()=>{
 const m=make();m.ingest(update());await m.flush(backend());
 const e=m.recent().events[0];assert.equal(typeof e.originalTextRevision,"string");assert.equal(e.originalSender,"20");
 assert.equal(Object.keys(e).includes("originalTextRevision"),false);assert.equal(Object.keys(e).includes("originalSender"),false);
});
