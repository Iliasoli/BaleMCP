import test from "node:test";
import assert from "node:assert/strict";
import {EventEmitter} from "node:events";
import {Backend} from "../backend.mjs";
import {BoundedCache,DIALOG_TTL_MS,MESSAGE_TTL_MS} from "../memory-cache.mjs";
import {EventMonitor} from "../events.mjs";
const owner="10",policy={owner,alias:"school",groupId:"100",channel:{id:"200",alias:"news"}};
const date=1797924000000;
function fixture(opts={}){
 let clock=date,historyText="hello",limited=false,starts=0;const calls=[],attemptTimes=[];
 class WS extends EventEmitter{
  async start(){starts++;}
  async stop(){}
  async request(_s,method,_q,payload){
   calls.push(method);attemptTimes.push(clock);
   if(limited)throw Object.assign(new Error("RESOURCE_EXHAUSTED"),{name:"BaleRpcError",code:8});
   if(method==="LoadDialogs")return {dialogs:[{peer:{type:2,id:100},ex_info:{ex_peer_type:2},sort_date:date},{peer:{type:2,id:200},ex_info:{ex_peer_type:3},sort_date:date-1},{peer:{type:2,id:999},ex_info:{ex_peer_type:2},sort_date:date-2}],group_peers:[{group_id:100,access_hash:"7"},{group_id:200,access_hash:"8"},{group_id:999,access_hash:"9"}]};
   if(method==="GetFullGroup")return {full_group:{id:200,is_member:{value:true}}};
   if(method==="LoadHistory")return {history:[{rid:"5",date,sender_uid:20,message:{text_message:{text:historyText}}}],users:[{id:20,name:"Test"}]};
   throw Error("unexpected RPC "+method);
  }
 }
 const b=new Backend({owner,token:"test"},policy,WS,{...opts,now:()=>clock});
 return {b,calls,attemptTimes,starts:()=>starts,advance:ms=>clock+=ms,push:(type,id)=>b.ws.emit("update",{update:{composed_update:{message:{peer:{type,id}}}}}),edit:()=>{historyText="edited";b.ws.emit("update",{update:{composed_update:{message:{peer:{type:2,id:100}}}}});},limit:()=>limited=true};
}
test("shared approved dialog scan serves group and channel without another LoadDialogs",async()=>{
 const f=fixture();const g=await f.b.group("school",{cached:true});
 assert.equal(g.id,"100");
 await f.b.channel("news",{cached:true});await f.b.channel("news",{cached:true});
 assert.deepEqual(f.calls,["LoadDialogs","GetFullGroup"]);
 assert.equal(f.b.dialogScan.peers.has("group:999"),false);
 await assert.rejects(f.b.group("unknown",{cached:true}),/GROUP_NOT_APPROVED/);
 await f.b.group("school");assert.equal(f.calls.filter(m=>m==="LoadDialogs").length,2);
 f.advance(DIALOG_TTL_MS+1);await f.b.group("school",{cached:true});
 assert.equal(f.calls.filter(m=>m==="LoadDialogs").length,3);
});
test("verified exact rows can be reused by notifications, live target never uses cache",async()=>{
 const f=fixture(),g=await f.b.group("school",{cached:true});
 assert.equal((await f.b.cachedTarget(g,"5|"+date)).row.message.text_message.text,"hello");
 await f.b.cachedTarget(g,"5|"+date);assert.equal(f.calls.filter(m=>m==="LoadHistory").length,1);
 await f.b.target(g,"5|"+date);assert.equal(f.calls.filter(m=>m==="LoadHistory").length,2);
 f.edit();assert.equal((await f.b.cachedTarget(g,"5|"+date)).row.message.text_message.text,"edited");
 assert.equal(f.calls.filter(m=>m==="LoadHistory").length,3);
 f.advance(MESSAGE_TTL_MS+1);await f.b.cachedTarget(g,"5|"+date);
 assert.equal(f.calls.filter(m=>m==="LoadHistory").length,4);
});
test("history snapshots are explicit, expire and invalidate on push updates",async()=>{
 const f=fixture(),g=await f.b.group("school",{cached:true});
 assert.equal((await f.b.cachedHistory(g,1,date+1)).cache.source,"live");
 assert.equal((await f.b.cachedHistory(g,1,date+1)).cache.source,"memory");
 assert.equal(f.calls.filter(m=>m==="LoadHistory").length,1);
 f.edit();assert.equal((await f.b.cachedHistory(g,1,date+1)).rows[0].message.text_message.text,"edited");
 assert.equal((await f.b.cachedHistory(g,1,date+1,{fresh:true})).cache.source,"live");
 assert.equal(f.calls.filter(m=>m==="LoadHistory").length,3);
 await f.b.close();assert.equal(f.b.connectionStatus().cache.groupRows.entries,0);
});
test("migrated third strike prevents all RPCs even after deadline until manual resume",async()=>{
 const f=fixture({rateLimit:{lastAt:date-3600000,until:date,strikes:3,rpcCode:8,method:"LoadDialogs"}});
 assert.equal(f.b.canAttempt(),false);
 await assert.rejects(f.b.group("school",{cached:true}),/BALE_RPC_MANUAL_HOLD/);
 assert.equal(f.calls.length,0);
 f.b.resumeRateLimit();await f.b.group("school",{cached:true});
 assert.equal(f.b.connectionStatus().rateLimit.strikes,3);
 f.limit();await assert.rejects(f.b.group("school"),/BALE_RPC_FAILED_LOADDIALOGS/);
 assert.equal(f.b.ready,false);assert.equal(f.b.connectionStatus().rateLimit.manualHold,true);
 assert.equal(f.b.connectionStatus().rpcCounts.LoadDialogs.failed,1);
 assert.throws(()=>f.b.resumeRateLimit(),/BALE_RECONNECT_BACKOFF/);
});
test("bounded memory cache evicts and expires without disk",()=>{
 let now=0;const c=new BoundedCache({now:()=>now,maxEntries:2,maxBytes:100,ttl:10});
 assert.equal(c.set("a",{text:"one"}),true);c.set("b",{text:"two"});c.set("c",{text:"three"});
 assert.equal(c.get("a"),null);assert.equal(c.status().entries,2);
 assert.equal(c.set("large","x".repeat(200)),false);now=10;assert.equal(c.status().entries,0);
});
test("startup delay and failed access do not cause repeated monitor probes",async()=>{
 let now=date,calls=0;const m=new EventMonitor(policy,{now:()=>now,startupDelayMs:60000});
 const b={ready:false,group:async()=>{calls++;throw Error("failure");}};
 await m.flush(b);assert.equal(calls,0);now+=60000;await m.flush(b);assert.equal(calls,1);
 for(let i=0;i<60;i++){now+=1000;await m.flush(b);}assert.equal(calls,1);
 now+=60000;await m.flush(b);assert.equal(calls,2);
});

test("busy group invalidation preserves channel membership, shared dialogs and sender names; other peers preserve group history",async()=>{
 const f=fixture(),g=await f.b.group("school",{cached:true});
 await f.b.channel("news",{cached:true});await f.b.cachedHistory(g,1,date+1);
 const scan=f.b.dialogScan,channelUntil=f.b.channelVerifiedUntil.get("200");
 assert.ok(channelUntil>date);
 assert.equal(f.b.connectionStatus().cache.senderNames.entries,1);
 for(let i=0;i<50;i++){f.push(2,200);f.push(1,100);f.push(2,999);}
 assert.equal((await f.b.cachedHistory(g,1,date+1)).cache.source,"memory");
 for(let i=0;i<50;i++)f.push(2,100);
 assert.equal(f.b.dialogScan,scan);assert.equal(f.b.channelVerifiedUntil.get("200"),channelUntil);
 assert.equal(f.b.connectionStatus().cache.senderNames.entries,1);
 assert.equal(f.b.connectionStatus().cache.groupRows.entries,0);
 assert.equal(f.b.connectionStatus().cache.historySnapshots.entries,0);
 await f.b.group("school",{cached:true});await f.b.channel("news",{cached:true});
 assert.equal(f.calls.filter(m=>m==="LoadDialogs").length,1);
 assert.equal(f.calls.filter(m=>m==="GetFullGroup").length,1);
 assert.equal((await f.b.cachedHistory(g,1,date+1)).cache.source,"live");
 // Unknown update types fail closed; they could signal a membership change.
 f.b.ws.emit("update",{update:{composed_update:{}}});
 assert.equal(f.b.dialogScan,null);assert.equal(f.b.channelVerifiedUntil.size,0);
 assert.equal(f.b.connectionStatus().cache.historySnapshots.entries,0);
});
test("concurrent RPCs share one paced rolling budget across all callers",async()=>{
 let f;f=fixture({rpcGapMs:750,rpcWindowLimit:3,rpcSleep:async ms=>f.advance(ms)});
 const rpc=()=>f.b.rpc("bale.messaging.v2.Messaging","LoadDialogs","LoadDialogs","LoadDialogs",{});
 await Promise.all([rpc(),rpc(),rpc()]);
 assert.deepEqual(f.attemptTimes,[date,date+750,date+1500]);assert.equal(f.starts(),1);
 await assert.rejects(rpc(),/BALE_LOCAL_RPC_BUDGET/);
 assert.equal(f.calls.length,3);assert.equal(f.b.canAttempt(),false);
 assert.equal(f.b.connectionStatus().rateLimit,null);
 f.advance(58500);await rpc();assert.equal(f.calls.length,4);
 assert.equal(f.b.connectionStatus().rpcLimiter.used,3);
});
test("one recovery RPC after cooldown; rejected probe persists third-strike hold through restart",async()=>{
 let saved;const f=fixture({rateLimit:{lastAt:date-1800000,until:date,strikes:2,rpcCode:8,method:"LoadDialogs"},persistRateLimit:v=>{saved=JSON.parse(JSON.stringify(v));}});
 f.limit();const rpc=()=>f.b.rpc("bale.messaging.v2.Messaging","LoadDialogs","LoadDialogs","LoadDialogs",{});
 const results=await Promise.allSettled(Array.from({length:8},rpc));
 assert.equal(results.every(r=>r.status==="rejected"),true);
 assert.equal(f.calls.length,1);assert.equal(f.starts(),1);
 assert.equal(saved.strikes,3);assert.equal(saved.until-date,3600000);assert.equal(saved.manualHold,true);
 let resumed;const restored=fixture({rateLimit:JSON.parse(JSON.stringify(saved)),persistRateLimit:v=>{resumed=JSON.parse(JSON.stringify(v));}});
 await assert.rejects(restored.b.group("school"),/BALE_RECONNECT_BACKOFF/);
 restored.advance(3600000);
 for(let i=0;i<10;i++)await assert.rejects(restored.b.group("school"),/BALE_RPC_MANUAL_HOLD/);
 assert.equal(restored.calls.length,0);assert.equal(restored.starts(),0);
 restored.b.resumeRateLimit();assert.equal(resumed.manualHold,false);
 assert.equal(restored.calls.length,0);assert.equal(resumed.strikes,3);
 const restarted=fixture({rateLimit:resumed});restarted.advance(3600000);
 assert.equal(restarted.b.canAttempt(),true);await restarted.b.group("school");assert.equal(restarted.calls.length,1);
});

test("event exact-target history misses skip unrelated sender resolution; matching rows resolve only their sender",async()=>{
 const f=fixture(),g=await f.b.group("school",{cached:true});const asked=[];
 f.b.rpc=async(_s,method,_q,_r,payload)=>{
  if(method==="LoadHistory")return {history:[{rid:"5",date,sender_uid:20,message:{text_message:{text:"test"}}},{rid:"6",date:date-1,sender_uid:21,message:{text_message:{text:"other"}}}]};
  if(method==="LoadUsers"){asked.push(payload.user_peers.map(p=>p.uid));return {users:[{id:20,name:"Target"},{id:21,name:"Other"}]};}
  throw Error("unexpected RPC "+method);
 };
 await assert.rejects(f.b.cachedTarget(g,"999|"+date),/MESSAGE_NOT_FOUND_IN_GROUP/);assert.deepEqual(asked,[]);
 const found=await f.b.cachedTarget(g,"5|"+date);assert.equal(found.names.get("20"),"Target");assert.deepEqual(asked,[[20]]);
 const other=await f.b.cachedTarget(g,"6|"+(date-1));assert.equal(other.names.get("21"),"Other");assert.deepEqual(asked,[[20],[21]]);
});

test("each approved channel needs independent membership verification and unknown updates revoke all cached verification",async()=>{
 const f=fixture();
 f.b.policy={owner,alias:"school",groupId:"100",channels:[{id:"200",alias:"news",events:true},{id:"300",alias:"sports",events:false}]};
 const rpcCalls=[];
 f.b.rpc=async(_s,method,_q,_r,payload)=>{
  rpcCalls.push([method,payload?.peer?.group_id]);
  if(method==="LoadDialogs")return {dialogs:[100,200,300].map((id,i)=>({peer:{type:2,id},ex_info:{ex_peer_type:i===0?2:3},sort_date:date-i})),group_peers:[100,200,300].map(group_id=>({group_id,access_hash:"7"}))};
  if(method==="GetFullGroup")return {full_group:{id:payload.peer.group_id,is_member:{value:true}}};
  throw Error("unexpected RPC "+method);
 };
 await f.b.channel("news",{cached:true});assert.equal(f.b.channelVerifiedUntil.has("300"),false);
 await f.b.channel("sports",{cached:true});await f.b.channel("news",{cached:true});await f.b.channel("sports",{cached:true});
 assert.deepEqual(rpcCalls.filter(x=>x[0]==="GetFullGroup").map(x=>x[1]),[200,300]);
 assert.equal(f.b.channelVerifiedUntil.size,2);
 f.b.invalidateUpdate({update:{composed_update:{}}});assert.equal(f.b.channelVerifiedUntil.size,0);
});
