import test from "node:test";
import assert from "node:assert/strict";
import {Backend} from "../backend.mjs";
import {refOf,parseRef} from "../policy.mjs";
import {canonicalChange,executeChange,reviewChange,previewDeletes,filterHistory,repeatedMessages,snapshot} from "../message-tools.mjs";
import {checkWriteCooldown} from "../auto-reply.mjs";
import {canonicalBatch,WriteQueue} from "../write-queue.mjs";

const g={id:"100",accessHash:"7"},owner="10";
const row=(rid,uid=owner,text="hello")=>({sender_uid:uid,date:1000+rid,rid:String(rid),message:{text_message:{text}}});
const change=(kind,r= row(1,"11"))=>({kind,messageRef:refOf(r)});
function fixture(r=row(1,"11")){
 const b=new Backend({}, {owner,groupId:g.id,send:true,messageTools:true,moderation:true},class {});
 b.target=async()=>({row:r,ref:parseRef(refOf(r))});
 b.groupMembers=async()=>({members:[{userId:owner,canPin:true,canDelete:true},{userId:"11",isAdmin:false}]});
 b.rpc=async()=>assert.fail("unexpected RPC");
 return b;
}

test("100 explicit own deletes fit, excessive duration, duplicate and oversized batches fail",()=>{
 const items=Array.from({length:100},(_,i)=>change("delete",row(i+1)));
 const batch={items,intervalSeconds:30};
 assert.deepEqual(canonicalBatch(batch),{...batch,delaySeconds:0});
 for(const invalid of [{...batch,items:[...items,change("delete",row(101))]},
  {...batch,intervalSeconds:75},{...batch,delaySeconds:3601},{...batch,delaySeconds:null},
  {...batch,items:[items[0],items[0]]}])assert.throws(()=>canonicalBatch(invalid));
});
test("shorter local pacing is opt-in and never shortens a privileged or automatic cooldown",()=>{
 const plan={items:[change("delete")],intervalSeconds:5};
 assert.throws(()=>canonicalBatch(plan));
 assert.deepEqual(canonicalBatch(plan,5),{...plan,delaySeconds:0});
 const last=[{at:10000,paced:true}];
 assert.throws(()=>checkWriteCooldown(last,14999,false,5000));
 checkWriteCooldown(last,15000,false,5000);
 assert.throws(()=>checkWriteCooldown(last,15000,true));
 assert.throws(()=>checkWriteCooldown(last,15000,false));
 assert.throws(()=>checkWriteCooldown([{at:10000,autoEventHash:"x"}],15000,false,5000));
 assert.throws(()=>checkWriteCooldown([{at:10000}],15000,false,5000));
});
test("delayed queue can pause and resume without resetting schedule or skipping items",async()=>{
 let time=100000;
 const q=new WriteQueue(()=>time,5),seen=[],plan={items:[change("delete"),change("delete",row(2))],intervalSeconds:5,delaySeconds:15};
 const tick=()=>q.tick({journal:[],enabled:true,run:async(j,item,i)=>{seen.push(i);return {status:"delete_acknowledged"};}});
 q.start("1","school",plan);
 q.pause();assert.throws(()=>q.start("2","school",plan));
 time+=14000;await tick();q.resume();await tick();assert.deepEqual(seen,[]);
 time+=1000;await tick();q.pause();time+=6000;await tick();assert.deepEqual(seen,[0]);
 q.resume();await tick();assert.deepEqual(seen,[0,1]);assert.equal(q.status().status,"completed");
 assert.throws(()=>q.resume());
 q.start("2","school",plan);q.pause();time+=7200000;
 assert.equal(q.resume().reason,"QUEUE_EXPIRED");
});
test("bulk preview coalesces adjacent history reads and binds exact order and contents",async()=>{
 const b=fixture(),rows=[row(2),row(1)],items=rows.map(r=>change("delete",r)).reverse();
 let reads=0;
 b.page=async()=>{reads++;return {rows,names:new Map()};};
 const {targets,digests}=await previewDeletes(b,g,items);
 assert.equal(reads,1);
 assert.deepEqual(targets.map(t=>t.messageRef),items.map(i=>i.messageRef));
 assert.notEqual(digests.get(refOf(row(1))),snapshot(row(1,owner,"changed")));
 await assert.rejects(previewDeletes(b,g,[change("delete",row(3))]),/MESSAGE_NOT_FOUND/);
 rows[0].sender_uid="11";
 await assert.rejects(previewDeletes(b,g,items),/DELETE_OWN/);
 await assert.rejects(previewDeletes(b,{id:"999"},items),/GROUP_NOT_APPROVED/);
});
test("history scan combines filters and never includes incoming refs in ownRefs",async()=>{
 const b=fixture(),rows=[row(1),row(2),row(3,"11"),row(4,owner,"HeLLo "),row(5,owner,"other")];
 b.history=async()=>({rows,names:new Map(),nextBefore:1001});
 const x=await filterHistory(b,g,{after:1001,kind:"text",query:"ELLO"});
 assert.equal(x.messages.length,3);assert.deepEqual(x.ownRefs,["2|1002","4|1004"]);
 assert.equal((await filterHistory(b,g,{senderId:"11"})).messages.length,1);
 assert.deepEqual(repeatedMessages(rows,3),[{senderId:owner,preview:"hello",messageRefs:["1|1001","2|1002","4|1004"]}]);
 await assert.rejects(filterHistory(b,g,{after:3,before:2}),/INVALID_TIME_RANGE/);
});
test("message changes require exact scope, opt-ins, permission and non-admin deletion target",async()=>{
 const action=change("delete"),b=fixture();
 for(const x of [{...action,all:true},{...action,kind:"ban"},{...action,kind:"edit"},{...action,messageRef:"*"}])assert.throws(()=>canonicalChange(x));
 await assert.rejects(reviewChange(b,{id:"999"},action),/GROUP_NOT_APPROVED/);
 b.policy.messageTools=false;await assert.rejects(reviewChange(b,g,action),/MESSAGE_TOOLS/);
 b.policy.messageTools=true;b.policy.moderation=false;await assert.rejects(reviewChange(b,g,action),/MODERATION_NOT/);
 b.policy.moderation=true;
 for(const role of [true,null]){
  b.groupMembers=async()=>({members:[{userId:owner,canDelete:true},{userId:"11",isAdmin:role}]});
  await assert.rejects(reviewChange(b,g,action),/TARGET_ROLE/);
 }
 b.groupMembers=async()=>({members:[{userId:owner,isAdmin:true}]});
 await assert.rejects(reviewChange(b,g,action),/PERMISSION_UNVERIFIED/);
});
test("pin and unpin affect one reviewed reference with the pinned SDK request shapes",async()=>{
 for(const kind of ["pin","unpin"]){
  const b=fixture(),action=change(kind);let authorized=false,calls=[];
  b.rpc=async(...args)=>calls.push([authorized,...args]);
  b.pinned=async()=>({messages:kind==="pin"?[action]:[],partial:true});
  const result=await executeChange(b,g,action,()=>{authorized=true;});
  const peer=b.peer(g),ref=parseRef(action.messageRef);
  assert.deepEqual(calls,[[true,"bale.messaging.v2.Messaging",kind==="pin"?"PinMessage":"UnPinMessages",
   kind==="pin"?"PinMessages":"UnPinMessages","DefaultResponse",
   kind==="pin"?{peer,message_id:ref,just_mine:false}:{peer,message_ids:[ref],all:false}]]);
  assert.equal(result.status,kind==="pin"?"pin_verified":"unpin_acknowledged");
 }
});
test("single moderator deletion is checked and never repeated on RPC failure",async()=>{
 const b=fixture();let calls=0;
 b.rpc=async()=>{calls++;throw Error("private");};
 const result=await executeChange(b,g,change("delete"),()=>{});
 assert.equal(result.status,"delivery_unknown");assert.equal(calls,1);
 assert.doesNotMatch(JSON.stringify(result),/private/);
});
test("only plain outgoing edits are accepted and the new text must be observed",async()=>{
 const r=row(1),b=fixture(r),action=canonicalChange({...change("edit",r),text:"new text"});
 await assert.rejects(reviewChange(fixture(),g,action),/EDIT_OWN/);
 r.message.text_message.mentions=["11"];
 await assert.rejects(reviewChange(b,g,action),/PLAIN_TEXT_ONLY/);
 delete r.message.text_message.mentions;
 let sent;
 b.rpc=async(s,m,q,a,payload)=>{sent={m,payload};r.message=payload.updated_message;};
 assert.equal((await executeChange(b,g,action,()=>{})).status,"edit_verified");
 assert.deepEqual(sent,{m:"UpdateMessage",payload:{peer:b.peer(g),rid:"1",updated_message:{text_message:{text:"new text"}}}});
});
test("an absent role remains unknown while a present protobuf false wrapper is non-admin",async()=>{
 const b=new Backend({}, {owner,groupId:g.id},class {});
 b.rpc=async(s,m)=>m==="LoadMembers"?{members:[
  {uid:10,is_admin:{value:true},permissions:{pin_message:true,delete_message:true}},
  {uid:11,is_admin:{}},{uid:12}
 ]}:{users:[]};
 const {members}=await b.groupMembers(g,200,true);
 assert.equal(members[0].canPin,true);assert.equal(members[0].canDelete,true);
 assert.equal(members[1].isAdmin,false);assert.equal(members[2].isAdmin,null);
 await assert.rejects(b.removalTarget(g,"12"),/MEMBER_ROLE_UNVERIFIED/);
});
