import test from "node:test";
import assert from "node:assert/strict";
import {Backend} from "../backend.mjs";
const g={id:"100",accessHash:"7"}, owner="10", policy={owner,alias:"school",groupId:g.id};
const row=(rid,date,text="hi")=>({rid:String(rid),date,sender_uid:10,message:{text_message:{text}}});
function fixture(pages){
 const b=new Backend({owner,token:"test"},policy,class {});
 const queries=[];b.page=async(_g,before,limit)=>{queries.push({before,limit});return {rows:pages.shift()??[],names:new Map([["10","Test"]])};};
 return {b,queries};
}
test("history pagination deduplicates inclusive page boundary",async()=>{
 const {b,queries}=fixture([[row(5,5000),row(4,4000)],[row(4,4000),row(3,3000)],[row(3,3000),row(2,2000)]]);
 const r=await b.history(g,4,6000);
 assert.deepEqual(r.rows.map(x=>x.rid),["5","4","3","2"]);
 assert.deepEqual(queries.map(x=>x.before),[6000,4000,3000]);
});
test("history stalls safely on duplicate page",async()=>{
 const {b}=fixture([[row(5,5000)],[row(5,5000)]]);
 const r=await b.history(g,10,6000);
 assert.equal(r.rows.length,1);assert.equal(r.endReason,"pagination_stalled");
});
test("exact target must be present in approved group result",async()=>{
 const {b}=fixture([[row(5,5000)]]);
 await assert.rejects(b.target(g,"6|5000"),/MESSAGE_NOT_FOUND_IN_GROUP/);
});
test("send passes exact peer and verifies message from returned history",async()=>{
 const {b}=fixture([]);let payload,sendCalls=0;
 b.rpc=async(_s,m,_q,_r,p)=>{assert.equal(m,"SendMessage");payload=p;sendCalls++;return {};};
 b.page=async()=>({rows:[row(payload.rid,6000,"test")],names:new Map()});
 const r=await b.send(g,"test");assert.equal(r.status,"sent_verified");assert.equal(sendCalls,1);assert.equal(payload.peer.id,100);assert.equal(payload.ex_peer.access_hash,"7");
});
test("failed send is not retried",async()=>{
 const {b}=fixture([]);let calls=0;b.rpc=async()=>{calls++;throw Error("network");};
 const r=await b.send(g,"test");assert.equal(r.status,"delivery_unknown");assert.equal(calls,1);
});
test("explicit no-send permission blocks before RPC",async()=>{
 const {b}=fixture([]);let calls=0;b.rpc=async()=>{calls++;};
 await assert.rejects(b.send({...g,canSend:false},"test"),/GROUP_SEND_PERMISSION_DENIED/);assert.equal(calls,0);
});
