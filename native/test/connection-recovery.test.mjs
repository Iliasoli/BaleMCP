import test from "node:test";
import assert from "node:assert/strict";
import {EventEmitter} from "node:events";
import {Backend} from "../backend.mjs";
const owner="10",policy={owner,alias:"school",groupId:"100"};
function fixture(options={}){
 let time=1000000,starts=0,stops=0,calls=0,failure=null;
 class WS extends EventEmitter{
  async start(){starts++;}
  async stop(){stops++;}
  async request(){calls++;if(failure)throw failure;return {dialogs:[{peer:{type:2,id:100},ex_info:{ex_peer_type:2}}],group_peers:[{group_id:100,access_hash:"7"}]};}
 }
 const b=new Backend({owner,token:"test"},policy,WS,{...options,now:()=>time});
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

test("confirmed Bale RPC code 8 persists a conservative cooldown across process restarts",async()=>{
 let saved=null;const f=fixture({persistRateLimit:value=>{saved=structuredClone(value);}});
 f.fail(Object.assign(rpcError("upstream rejected"),{code:8}));
 await assert.rejects(f.b.group("school"),/BALE_RPC_FAILED_LOADDIALOGS/);
 const status=f.b.connectionStatus();
 assert.equal(status.lastFailure.kind,"rate_limit");assert.equal(status.lastFailure.rpcCode,8);
 assert.equal(status.reloginRequired,false);assert.equal(saved.until-1000000,900000);
 assert.equal(status.rateLimit.active,true);assert.equal(status.transportOpen,false);
 const restored=fixture({rateLimit:saved});
 assert.equal(restored.b.canAttempt(),false);
 for(let i=0;i<100;i++)await assert.rejects(restored.b.group("school"),/BALE_RECONNECT_BACKOFF/);
 assert.equal(restored.counts().calls,0);assert.equal(restored.counts().starts,0);
 restored.advance(899999);assert.equal(restored.b.canAttempt(),false);
 restored.advance(1);await restored.b.group("school");
 assert.equal(restored.b.connectionStatus().accountVerified,true);
 assert.equal(restored.b.connectionStatus().rateLimit.active,false);
});
test("repeated confirmed limits escalate even after a successful RPC",async()=>{
 let saved=null;const f=fixture({persistRateLimit:value=>{saved=structuredClone(value);}});
 const limited=Object.assign(rpcError("RESOURCE_EXHAUSTED"),{code:8});
 for(let i=0;i<5;i++){
  f.fail(limited);await assert.rejects(f.b.group("school"),/BALE_RPC_FAILED_LOADDIALOGS/);
  const delay=Math.min(7200000,900000*2**i);
  assert.equal(saved.until-saved.lastAt,delay);assert.equal(saved.strikes,i+1);
  f.advance(delay);f.fail(null);if(i>=2){assert.equal(f.b.canAttempt(),false);await assert.rejects(f.b.group("school"),/BALE_RPC_MANUAL_HOLD/);f.b.resumeRateLimit();}await f.b.group("school");
 }
 assert.equal(f.b.connectionStatus().rateLimit.strikes,5);
 f.advance(86400000);f.fail(limited);await assert.rejects(f.b.group("school"),/BALE_RPC_FAILED_LOADDIALOGS/);
 assert.equal(saved.strikes,1);
});
test("numeric RPC diagnostics never persist upstream response text or credentials",async()=>{
 let saved=null;const f=fixture({persistRateLimit:value=>{saved=structuredClone(value);}});
 f.fail(Object.assign(rpcError("rate limit: secret-token"),{code:8}));
 await assert.rejects(f.b.group("school"),/BALE_RPC_FAILED_LOADDIALOGS/);
 assert.equal(saved.rpcCode,8);assert.ok(!JSON.stringify(saved).includes("secret-token"));
 assert.ok(!JSON.stringify(f.b.connectionStatus()).includes("secret-token"));
});
test("unrelated numeric errors are not mistaken for Bale RPC code 8",()=>{
 const f=fixture();assert.equal(f.b.failureKind(Object.assign(new Error("network"),{code:8})),"transport");
 assert.equal(f.b.failureKind(Object.assign(rpcError("permission denied"),{code:7})),"rpc_rejected");
});
test("invalid persisted cooldown metadata is rejected without opening a socket",()=>{
 assert.throws(()=>fixture({rateLimit:{until:1000001,lastAt:1000000,strikes:1,rpcCode:8,method:"LoadDialogs",token:"forbidden"}}),/INVALID_RPC_RATE_LIMIT_STATE/);
});
