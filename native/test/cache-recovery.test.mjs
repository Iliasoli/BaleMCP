import test from "node:test";
import assert from "node:assert/strict";
import {EventEmitter} from "node:events";
import {Backend} from "../backend.mjs";
import {BoundedCache,DIALOG_TTL_MS,MESSAGE_TTL_MS} from "../memory-cache.mjs";
import {EventMonitor} from "../events.mjs";
const owner="10",policy={owner,alias:"school",groupId:"100",channel:{id:"200",alias:"news"}};
const date=1797924000000;
function fixture(opts={}){
 let clock=date,historyText="hello",limited=false;const calls=[];
 class WS extends EventEmitter{
  async start(){}
  async stop(){}
  async request(_s,method,_q,payload){
   calls.push(method);
   if(limited)throw Object.assign(new Error("RESOURCE_EXHAUSTED"),{name:"BaleRpcError",code:8});
   if(method==="LoadDialogs")return {dialogs:[{peer:{type:2,id:100},ex_info:{ex_peer_type:2},sort_date:date},{peer:{type:2,id:200},ex_info:{ex_peer_type:3},sort_date:date-1},{peer:{type:2,id:999},ex_info:{ex_peer_type:2},sort_date:date-2}],group_peers:[{group_id:100,access_hash:"7"},{group_id:200,access_hash:"8"},{group_id:999,access_hash:"9"}]};
   if(method==="GetFullGroup")return {full_group:{id:200,is_member:{value:true}}};
   if(method==="LoadHistory")return {history:[{rid:"5",date,sender_uid:20,message:{text_message:{text:historyText}}}],users:[{id:20,name:"Test"}]};
   throw Error("unexpected RPC "+method);
  }
 }
 const b=new Backend({owner,token:"test"},policy,WS,{...opts,now:()=>clock});
 return {b,calls,advance:ms=>clock+=ms,edit:()=>{historyText="edited";b.ws.emit("update",{update:{composed_update:{message:{}}}});},limit:()=>limited=true};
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
 const b={ready:true,group:async()=>{calls++;throw Error("failure");}};
 await m.flush(b);assert.equal(calls,0);now+=60000;await m.flush(b);assert.equal(calls,1);
 for(let i=0;i<60;i++){now+=1000;await m.flush(b);}assert.equal(calls,1);
 now+=60000;await m.flush(b);assert.equal(calls,2);
});
