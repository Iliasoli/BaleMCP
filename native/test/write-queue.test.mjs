import test from "node:test";
import assert from "node:assert/strict";
import {canonicalBatch,WriteQueue,queueDueAt} from "../write-queue.mjs";
const batch=(items,intervalSeconds=30)=>({items,intervalSeconds});
const send=text=>({kind:"send",text}),del=messageRef=>({kind:"delete",messageRef});
test("batch preserves explicitly repeated text and rejects unbounded or ambiguous actions",()=>{
 assert.deepEqual(canonicalBatch(batch([send("same"),send("same")])).items,[send("same"),send("same")]);
 for(const x of [batch([],30),batch([send("a")],29),batch([send("a")],301),batch(Array.from({length:21},()=>send("x"))),batch([{kind:"delete",messageRef:"*"}]),batch([del("1|1000"),del("1|1000")]),batch([{kind:"send",text:"x",repeat:5}])])assert.throws(()=>canonicalBatch(x));
});
test("queue paces intentional repeats and respects intervening write and backoff",async()=>{
 let now=100000;const q=new WriteQueue(()=>now),seen=[],journal=[];q.start("batch","school",batch([send("x"),send("x")],30));
 const tick=()=>q.tick({enabled:true,journal,backoffUntil:now<160000?160000:0,run:async(j,item,i)=>{seen.push([j.id,item.text,i]);journal.push({at:now});return {status:"sent_verified",messageRef:String(i+1)+"|1000"};}});
 await tick();assert.equal(seen.length,0);now=160000;await tick();assert.equal(seen.length,1);now=189999;await tick();assert.equal(seen.length,1);journal.push({at:185000});now=190000;await tick();assert.equal(seen.length,1);now=215000;await tick();assert.deepEqual(seen,[["batch","x",0],["batch","x",1]]);assert.equal(q.status().status,"completed");
});
test("unknown delivery stops batch, never retries or attempts next item",async()=>{
 let now=100000;const q=new WriteQueue(()=>now);q.start("b","school",batch([send("a"),send("b")]));let calls=0;
 const tick=()=>q.tick({enabled:true,journal:[],backoffUntil:0,run:async()=>{calls++;return {status:"delivery_unknown"};}});
 await tick();now+=100000;await tick();assert.equal(calls,1);assert.equal(q.status().status,"stopped");assert.equal(q.status().remaining,1);
});
test("cancel, expiry and disabled permission prevent further execution",async()=>{
 let now=100000;const q=new WriteQueue(()=>now);let calls=0;const tick=enabled=>q.tick({enabled,journal:[],backoffUntil:0,run:async()=>{calls++;return {status:"sent_verified"};}});
 q.start("a","school",batch([send("a")]));assert.throws(()=>q.start("b","school",batch([send("b")])));q.cancel();await tick(true);q.start("c","school",batch([send("a")]));await tick(false);q.start("d","school",batch([send("a")]));now+=7200000;await tick(true);assert.equal(calls,0);assert.equal(q.status().reason,"QUEUE_EXPIRED");
});
test("local cooldown denial delays safely and acknowledged own delete progresses",async()=>{
 let now=100000;const q=new WriteQueue(()=>now);q.start("b","school",batch([del("1|1000")]));let calls=0;
 const tick=()=>q.tick({enabled:true,journal:[],backoffUntil:0,run:async()=>{if(++calls===1)throw Object.assign(Error(),{code:"WRITE_RATE_LIMIT"});return {status:"delete_acknowledged",messageRef:"1|1000",verification:"not_observed_in_bounded_history"};}});
 await tick();assert.equal(q.status().attempted,0);now+=29999;await tick();assert.equal(calls,1);now++;await tick();assert.equal(q.status().completed,1);assert.equal(queueDueAt([{at:100000}],0,110000,60000),160000);
});

test("omitted delay and explicit zero have identical canonical approval payloads",()=>{
 const plan=batch([send("a")]);assert.deepEqual(canonicalBatch(plan),canonicalBatch({...plan,delaySeconds:0}));assert.equal(canonicalBatch(plan).delaySeconds,0);
 assert.notDeepEqual(canonicalBatch(plan),canonicalBatch({...plan,delaySeconds:1}));assert.throws(()=>canonicalBatch({...plan,delaySeconds:null}));
});
