import test from "node:test";
import assert from "node:assert/strict";
import {request} from "node:https";
import {checkServerIdentity} from "node:tls";
import {candidateCallbackHost,WebhookEvents,EventError,pinnedRequestOptions} from "../webhook-events.mjs";
const policy={alias:"school",eventMonitor:true};
const params={name:"bale.message.created",arguments:{alias:"school"},delivery:{mode:"webhook",url:"https://receiver.example.com/private/path?secret=hidden",secret:"whsec_"+Buffer.alloc(32,7).toString("base64")}};
test("callback diagnostic exposes only normalized hostname, never path or secret",()=>{assert.equal(candidateCallbackHost(params,policy),"receiver.example.com");});
test("invalid callback diagnostic does not authorize or resolve destinations",()=>{for(const url of ["http://receiver.example.com","https://127.0.0.1","https://user@receiver.example.com","https://receiver.example.com:8443","https://receiver.example.com/#fragment"])assert.equal(candidateCallbackHost({...params,delivery:{...params.delivery,url}},policy),null);assert.equal(candidateCallbackHost({...params,arguments:{alias:"other"}},policy),null);assert.equal(candidateCallbackHost(params,{...policy,eventMonitor:false}),null);assert.equal(candidateCallbackHost({...params,delivery:{...params.delivery,secret:"wrong"}},policy),null);assert.equal(policy.eventCallbackHost,undefined);});

test("failed callback exposes only categorized failure and HTTP status",async()=>{
 const manager=new WebhookEvents({policy:{...policy,eventCallbackHost:"receiver.example.com"},principal:"test",post:async()=>({status:403,body:"private response text"})});
 await assert.rejects(manager.subscribe(params));
 const status=manager.status();assert.equal(status.subscriptions,0);assert.equal(status.subscriptionAttempts,1);assert.equal(status.lastSubscription.stage,"verify_callback");assert.equal(status.lastSubscription.reason,"challenge_failed");assert.equal(status.lastSubscription.httpStatus,403);assert.equal(JSON.stringify(status).includes("private response text"),false);assert.equal(JSON.stringify(status).includes("whsec_"),false);
});
test("network failure distinguished from HTTP rejection",async()=>{
 const manager=new WebhookEvents({policy:{...policy,eventCallbackHost:"receiver.example.com"},principal:"test",post:async()=>{throw new EventError(-32015,"timeout");}});
 await assert.rejects(manager.subscribe(params));assert.equal(manager.status().lastSubscription.reason,"timeout");assert.equal(manager.status().lastSubscription.httpStatus,null);
});

test("real Node HTTPS request accepts pinned TLS options and retains hostname checks",()=>{
 const opts=pinnedRequestOptions(new URL("https://receiver.example.com/callback"),"192.0.2.10",{"Content-Type":"application/json"},AbortSignal.timeout(1000));
 assert.equal(opts.hostname,"192.0.2.10");
 assert.equal(opts.servername,"receiver.example.com");
 assert.equal(opts.headers.Host,"receiver.example.com");
 assert.equal(opts.rejectUnauthorized,true);
 assert.equal(opts.checkServerIdentity,checkServerIdentity);
 // Construct the real HTTPS request against loopback only, then destroy it
 // immediately. No external DNS, callback, credentials or message transmission.
 const req=request({...opts,hostname:"127.0.0.1",port:1});
 req.on("error",()=>{});req.destroy();
});
