import test from "node:test";
import assert from "node:assert/strict";
import {EventEmitter} from "node:events";
import {Backend} from "../backend.mjs";
const owner="10",policy={owner,alias:"school",groupId:"100"};
function fixture(){
 let time=1000000,starts=0,stops=0,calls=0,failure=null;
 class WS extends EventEmitter{
  async start(){starts++;}
  async stop(){stops++;}
  async request(){calls++;if(failure)throw failure;return {dialogs:[{peer:{type:2,id:100},ex_info:{ex_peer_type:2}}],group_peers:[{group_id:100,access_hash:"7"}]};}
 }
 const b=new Backend({owner,token:"test"},policy,WS,{now:()=>time});
 return {b,advance:n=>{time+=n;},fail:e=>{failure=e;},counts:()=>({starts,stops,calls})};
}
const rpcError=message=>Object.assign(new Error(message),{name:"BaleRpcError"});
test("ordinary application errors retain socket and share bounded exponential retry across calls",async()=>{
 const f=fixture();await f.b.group("school");assert.equal(f.b.connectionStatus().accountVerified,true);
 f.fail(rpcError("temporary failure"));await assert.rejects(f.b.group("school"),/BALE_RPC_FAILED_LOADDIALOGS/);
 assert.equal(f.b.connectionStatus().transportOpen,true);assert.equal(f.b.connectionStatus().accountVerified,false);
 assert.equal(f.b.connectionStatus().lastFailure.kind,"rpc_rejected");assert.equal(f.b.canAttempt(),false);
 for(let i=0;i<100;i++)await assert.rejects(f.b.group("school"),/BALE_RECONNECT_BACKOFF/);
 assert.deepEqual(f.counts(),{starts:1,stops:0,calls:2});
 f.advance(5000);await assert.rejects(f.b.group("school"),/BALE_RPC_FAILED_LOADDIALOGS/);
 assert.equal(f.b.connectionStatus().consecutiveFailures,2);
 f.advance(9999);assert.equal(f.b.canAttempt(),false);f.advance(1);f.fail(null);
 await f.b.group("school");assert.equal(f.b.connectionStatus().accountVerified,true);assert.equal(f.b.connectionStatus().consecutiveFailures,0);assert.equal(f.b.connectionStatus().retryAt,null);assert.equal(f.counts().starts,1);
});
test("transport failure reconnects after backoff without retrying the original RPC",async()=>{
 const f=fixture();await f.b.group("school");f.fail(new Error("Timed out waiting for Bale response 2"));
 await assert.rejects(f.b.group("school"),/BALE_RPC_FAILED_LOADDIALOGS/);assert.equal(f.b.connectionStatus().lastFailure.kind,"timeout");
 assert.deepEqual(f.counts(),{starts:1,stops:1,calls:2});assert.equal(f.b.ready,false);
 f.advance(5000);f.fail(null);await f.b.group("school");assert.deepEqual(f.counts(),{starts:2,stops:1,calls:3});
});
test("explicit authentication failure stops reconnecting without leaking upstream error text",async()=>{
 const f=fixture();f.fail(rpcError("access token expired: secret"));
 await assert.rejects(f.b.group("school"),/BALE_RELOGIN_REQUIRED/);
 f.advance(600000);assert.equal(f.b.canAttempt(),false);
 await assert.rejects(f.b.group("school"),/BALE_RELOGIN_REQUIRED/);
 assert.equal(f.counts().calls,1);assert.equal(f.b.connectionStatus().reloginRequired,true);
 assert.ok(!JSON.stringify(f.b.connectionStatus()).includes("secret"));
});
test("spontaneous close resets verified status and avoids immediate reconnect storm",async()=>{
 const f=fixture();await f.b.group("school");f.b.ws.emit("close");
 assert.equal(f.b.connectionStatus().accountVerified,false);assert.equal(f.b.canAttempt(),false);
 await assert.rejects(f.b.group("school"),/BALE_RECONNECT_BACKOFF/);
 f.advance(5000);await f.b.group("school");assert.equal(f.b.connectionStatus().accountVerified,true);assert.equal(f.counts().starts,2);
});
test("retry delay is capped at five minutes",async()=>{
 const f=fixture();f.fail(rpcError("temporary failure"));let time=1000000;
 for(let i=0;i<10;i++){await assert.rejects(f.b.group("school"),/BALE_RPC_FAILED_LOADDIALOGS/);const next=Date.parse(f.b.connectionStatus().retryAt);assert.equal(next-time,Math.min(300000,5000*2**i));f.advance(next-time);time=next;}
});
