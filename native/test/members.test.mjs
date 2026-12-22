import test from "node:test";
import assert from "node:assert/strict";
import {Backend} from "../backend.mjs";
const g={id:"100",accessHash:"7"},policy={owner:"10",groupId:"100",alias:"school"};
const fixture=()=>new Backend({owner:"10",token:"test"},policy,class {});
test("roster uses only approved group, paginates exact cursor, filters user data",async()=>{
 const b=fixture(),calls=[];b.rpc=async(s,m,q,r,p)=>{
  calls.push([s,m,p]);if(m==="LoadMembers"){assert.equal(s,"bale.groups.v1.Groups");assert.deepEqual(p.group,{group_id:100,access_hash:"7"});return p.next?{members:[{uid:12}]}:{members:[{uid:11,inviter_uid:99}],next:Buffer.from("page2")};}
  assert.equal(m,"LoadUsers");assert.deepEqual(p.user_peers.map(x=>x.uid),[11,12]);return {users:[{id:11,name:"One",phone:"secret"},{id:12,name:"Two"},{id:99,name:"Other"}]};
 };
 const x=await b.groupMembers(g,100);assert.deepEqual(x.members,[{userId:"11",displayName:"One"},{userId:"12",displayName:"Two"}]);assert.equal(x.partial,false);assert.equal(x.pages,2);assert.deepEqual(calls[1][2].next,{value:"page2"});
});
test("roster denies unapproved group and propagates first upstream refusal",async()=>{
 const b=fixture();let calls=0;b.rpc=async()=>{calls++;throw Error("DENIED");};await assert.rejects(b.groupMembers({...g,id:"999"}),/GROUP_NOT_APPROVED/);assert.equal(calls,0);await assert.rejects(b.groupMembers(g),/DENIED/);assert.equal(calls,1);
});
test("opaque cursor is not guessed and roster is marked partial",async()=>{
 const b=fixture();let pages=0;b.rpc=async(s,m)=>{if(m==="LoadMembers"){pages++;return {members:[{uid:11}],next:Buffer.from([255])};}return {users:[]};};const x=await b.groupMembers(g);assert.equal(pages,1);assert.equal(x.partial,true);assert.equal(x.endReason,"unsupported_cursor");assert.deepEqual(x.members,[{userId:"11",displayName:null}]);
});
test("history exposes only exact sender ID, not arbitrary peer metadata",()=>{
 const b=fixture();const x=b.present({rid:"1",date:1000,sender_uid:11,message:{text_message:{text:"Hello"}},access_hash:"secret"},new Map([["11","One"]]));assert.equal(x.senderId,"11");assert.equal(x.senderName,"One");assert.equal("access_hash" in x,false);
});

test("skip malformed member records, continue valid cursors, and never claim full coverage",async()=>{
 const b=fixture();let calls=0;
 b.rpc=async(s,m,q,r,p)=>{
  if(m==="LoadMembers"){calls++;return p.next?{members:Array.from({length:21},(_,i)=>({uid:31+i}))}:{members:[...Array.from({length:20},(_,i)=>({uid:11+i})),{uid:0}],next:Buffer.from("page2")};}
  return {users:[]};
 };
 const x=await b.groupMembers(g,100);
 assert.equal(calls,2);assert.equal(x.returned,41);assert.equal(x.invalidRecords,1);
 assert.equal(x.partial,true);assert.equal(x.endReason,"invalid_member_record");
 assert.equal(x.members.at(-1).userId,"51");
});
test("malformed rows do not hide subsequent cursor errors or fabricate members",async()=>{
 const b=fixture();b.rpc=async(s,m)=>m==="LoadMembers"?{members:[null,{uid:0},{uid:11}],next:Buffer.from([255])}:{users:[]};
 const x=await b.groupMembers(g);
 assert.equal(x.invalidRecords,2);assert.equal(x.partial,true);assert.equal(x.endReason,"unsupported_cursor");
 assert.deepEqual(x.members,[{userId:"11",displayName:null}]);
});
