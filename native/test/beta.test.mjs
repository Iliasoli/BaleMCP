import test from "node:test";
import assert from "node:assert/strict";
import {candidateCallbackHost} from "../webhook-events.mjs";
const policy={alias:"school",eventMonitor:true};
const params={name:"bale.message.created",arguments:{alias:"school"},delivery:{mode:"webhook",url:"https://receiver.example.com/private/path?secret=hidden",secret:"whsec_"+Buffer.alloc(32,7).toString("base64")}};
test("callback diagnostic exposes only normalized hostname, never path or secret",()=>{assert.equal(candidateCallbackHost(params,policy),"receiver.example.com");});
test("invalid callback diagnostic does not authorize or resolve destinations",()=>{for(const url of ["http://receiver.example.com","https://127.0.0.1","https://user@receiver.example.com","https://receiver.example.com:8443","https://receiver.example.com/#fragment"])assert.equal(candidateCallbackHost({...params,delivery:{...params.delivery,url}},policy),null);assert.equal(candidateCallbackHost({...params,arguments:{alias:"other"}},policy),null);assert.equal(candidateCallbackHost(params,{...policy,eventMonitor:false}),null);assert.equal(candidateCallbackHost({...params,delivery:{...params.delivery,secret:"wrong"}},policy),null);assert.equal(policy.eventCallbackHost,undefined);});
