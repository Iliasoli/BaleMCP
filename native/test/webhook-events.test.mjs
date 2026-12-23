import test from "node:test";
import assert from "node:assert/strict";
import {WebhookEvents,publicIPv4,callbackUrl,keyOf,signedHeaders} from "../webhook-events.mjs";
import {createHmac} from "node:crypto";
const secret="whsec_"+Buffer.alloc(32,7).toString("base64"),secret2="whsec_"+Buffer.alloc(32,9).toString("base64");
const policy={alias:"school",eventMonitor:true,eventCallbackHost:"receiver.example.com"};
const url="https://receiver.example.com/callback";
const params={name:"bale.message.created",arguments:{alias:"school"},delivery:{mode:"webhook",url,secret},cursor:null};
const now=1797924000000;
const evt={eventId:"evt_abc",name:params.name,timestamp:new Date(now+1).toISOString(),data:{alias:"school",messageRef:"5|1797924000001",senderName:"Test",text:"Hello"},cursor:null};
function fixture({initial=[],post,clock=()=>now}={}){
 let saved=[],calls=[];
 const manager=new WebhookEvents({policy,principal:"owner",subscriptions:initial,now:clock,persist:x=>{saved=structuredClone(x);},random:()=>"testchallenge",post:async(u,h,b,host)=>{calls.push({u,h,b,host});if(post)return post(u,h,b);const x=JSON.parse(b);return {status:200,body:JSON.stringify({challenge:x.challenge})};}});
 return {manager,calls,get saved(){return saved;}};
}
test("callback URL and IP restrictions",()=>{for(const ip of ["127.0.0.1","10.0.0.1","169.254.169.254","100.64.1.1","192.0.2.1","198.18.0.1","203.0.113.1","::1","224.0.0.1"])assert.equal(publicIPv4(ip),false,ip);assert.equal(publicIPv4("8.8.8.8"),true);assert.equal(callbackUrl(url,policy.eventCallbackHost).href,url);for(const u of ["http://receiver.example.com","https://127.0.0.1","https://receiver.example.com.evil.example","https://user@receiver.example.com","https://receiver.example.com:8443","https://receiver.example.com/#fragment"])assert.throws(()=>callbackUrl(u,policy.eventCallbackHost));});
test("Standard Webhooks signature covers exact body bytes",()=>{const sub={id:"sub_test",secret},body='{"text":"سلام"}',h=signedHeaders(sub,"evt_test",body,now);assert.equal(h["webhook-signature"],"v1,"+createHmac("sha256",keyOf(secret)).update("evt_test."+Math.floor(now/1000)+"."+body).digest("base64"));assert.throws(()=>keyOf("whsec_YQ=="));});
test("challenge, idempotent subscribe, persisted refresh and unsubscribe",async()=>{const f=fixture();const x=await f.manager.subscribe(params);assert.equal(f.calls.length,1);assert.equal((await f.manager.subscribe(params)).id,x.id);assert.equal(f.calls.length,1);const restored=fixture({initial:f.saved});assert.equal(restored.manager.status().subscriptions,1);assert.equal((await restored.manager.subscribe(params)).id,x.id);assert.equal(restored.calls.length,0);restored.manager.unsubscribe({name:params.name,arguments:params.arguments,delivery:{mode:"webhook",url}});assert.equal(restored.manager.status().subscriptions,0);});
test("wrong challenge, filter, host and missing opt-in rejected",async()=>{const f=fixture({post:()=>({status:200,body:'{"challenge":"wrong"}'})});await assert.rejects(f.manager.subscribe(params));assert.equal(f.manager.status().subscriptions,0);await assert.rejects(f.manager.subscribe({...params,arguments:{alias:"other"}}));await assert.rejects(f.manager.subscribe({...params,delivery:{...params.delivery,url:"https://evil.example.com"}}));const off=new WebhookEvents({policy:{...policy,eventCallbackHost:null},principal:"owner"});await assert.rejects(off.subscribe(params));});
test("only new matching events delivered and unsubscribe stops queue",async()=>{const f=fixture();await f.manager.subscribe(params);f.manager.enqueue({...evt,data:{...evt.data,alias:"other"}});f.manager.enqueue({...evt,timestamp:new Date(now-1).toISOString()});f.manager.enqueue(evt);f.manager.enqueue(evt);assert.equal(f.manager.status().queued,1);await f.manager.tick(async()=>{});assert.equal(f.manager.status().delivered,1);assert.equal(f.calls[1].h["webhook-id"],evt.eventId);assert.deepEqual(JSON.parse(f.calls[1].b),evt);f.manager.enqueue({...evt,eventId:"evt_2"});f.manager.unsubscribe({name:params.name,arguments:params.arguments,delivery:{mode:"webhook",url}});assert.equal(f.manager.status().queued,0);});
test("bounded retry preserves id, group access checked and 410 removes subscription",async()=>{let time=now;let count=0;const f=fixture({clock:()=>time,post:(u,h,b)=>{const x=JSON.parse(b);return x.type==="verification"?{status:200,body:JSON.stringify({challenge:x.challenge})}:{status:++count===1?503:410,body:""};}});await f.manager.subscribe(params);f.manager.enqueue(evt);await f.manager.tick(async()=>{});assert.equal(f.manager.status().queued,1);time+=5000;await f.manager.tick(async()=>{});assert.equal(f.calls[1].h["webhook-id"],f.calls[2].h["webhook-id"]);assert.equal(f.manager.status().subscriptions,0);const g=fixture();await g.manager.subscribe(params);g.manager.enqueue(evt);await g.manager.tick(async()=>{throw Error("denied")});assert.equal(g.calls.length,1);assert.equal(g.manager.status().dropped,1);});
test("expiry, secret rotation and principal binding",async()=>{let time=now;const f=fixture({clock:()=>time});const first=await f.manager.subscribe(params);const second=await f.manager.subscribe({...params,ttlMs:1000,delivery:{...params.delivery,secret:secret2}});assert.equal(first.id,second.id);assert.equal(f.calls.length,2);assert.equal(f.saved[0].previousSecret,secret);const wrong=new WebhookEvents({policy,principal:"different",subscriptions:f.saved,now:()=>time});assert.equal(wrong.status().subscriptions,0);time+=2000;assert.equal(f.manager.status().subscriptions,0);});

test("reply eligibility requires successful delivery to an active subscription",async()=>{const f=fixture();await f.manager.subscribe(params);f.manager.enqueue(evt);assert.equal(f.manager.hasDelivered(evt.eventId),false);await f.manager.tick(async()=>{});assert.equal(f.manager.hasDelivered(evt.eventId),true);f.manager.unsubscribe({name:params.name,arguments:params.arguments,delivery:{mode:"webhook",url}});assert.equal(f.manager.hasDelivered(evt.eventId),false);});

test("group and channel subscriptions are isolated and access rechecked for the correct alias",async()=>{
 const calls=[],checks=[];let saved=[];
 const scoped={...policy,channel:{id:"200",alias:"news"}};
 const manager=new WebhookEvents({policy:scoped,principal:"owner",now:()=>now,persist:v=>{saved=structuredClone(v);},random:()=>"testchallenge",post:async(u,h,b)=>{calls.push({h,b});return {status:200,body:JSON.stringify({challenge:JSON.parse(b).challenge})};}});
 const groupSub=await manager.subscribe(params);
 const channelSub=await manager.subscribe({...params,arguments:{alias:"news"}});
 assert.notEqual(groupSub.id,channelSub.id);
 assert.deepEqual(manager.status().subscriptionsByAlias,{school:1,news:1});assert.equal(manager.subscriptionCount("news"),1);assert.equal(manager.subscriptionCount("other"),0);
 assert.deepEqual(manager.list().events[0].inputSchema.properties.alias.enum,["school","news"]);
 manager.enqueue({...evt,eventId:"evt_channel",data:{...evt.data,alias:"news",sourceKind:"channel"}});
 assert.equal(manager.status().queued,1);
 await manager.tick(async alias=>checks.push(alias));
 assert.deepEqual(checks,["news"]);assert.equal(calls.at(-1).h["X-MCP-Subscription-Id"],channelSub.id);
 manager.enqueue(evt);await manager.tick(async alias=>checks.push(alias));assert.deepEqual(checks,["news","school"]);assert.equal(calls.at(-1).h["X-MCP-Subscription-Id"],groupSub.id);
 const restored=new WebhookEvents({policy,principal:"owner",subscriptions:saved,now:()=>now});assert.equal(restored.status().subscriptions,1);
 await assert.rejects(manager.subscribe({...params,arguments:{alias:"unknown"}}));
});

test("private subscriptions use exact approved alias and preserve group subscription identity",async()=>{
 const calls=[];const scoped={...policy,privateChats:[{alias:"friend",id:"20"}]};
 const manager=new WebhookEvents({policy:scoped,principal:"owner",now:()=>now,random:()=>"testchallenge",post:async(u,h,b)=>{calls.push({h,b});return {status:200,body:JSON.stringify({challenge:JSON.parse(b).challenge})};}});
 const group=await manager.subscribe(params),original=await fixture().manager.subscribe(params);assert.equal(group.id,original.id);
 const priv=await manager.subscribe({...params,arguments:{alias:"friend"}});assert.notEqual(priv.id,group.id);
 assert.deepEqual(manager.status().subscriptionsByAlias,{school:1,friend:1});
 manager.enqueue({...evt,eventId:"evt_private",data:{...evt.data,alias:"friend",sourceKind:"private"}});assert.equal(manager.status().queued,1);
 await manager.tick(async alias=>assert.equal(alias,"friend"));assert.equal(calls.at(-1).h["X-MCP-Subscription-Id"],priv.id);
 await assert.rejects(manager.subscribe({...params,arguments:{alias:"stranger"}}));
});

test("temporary access outage defers webhook and still rechecks access before delivery",async()=>{let time=now;const f=fixture({clock:()=>time});await f.manager.subscribe(params);f.manager.enqueue(evt);await f.manager.tick(async()=>{throw Object.assign(new Error("offline"),{code:"BALE_RPC_FAILED_LOADDIALOGS"});});assert.equal(f.manager.status().queued,1);assert.equal(f.manager.status().dropped,0);assert.equal(f.calls.length,1);time+=5000;await f.manager.tick(async()=>{});assert.equal(f.manager.status().delivered,1);assert.equal(f.calls.length,2);});
