import test from "node:test";
import assert from "node:assert/strict";
import {Backend} from "../backend.mjs";
const g={id:"100",accessHash:"7",title:"Dialog",canSend:true,availableReactions:["👍"]};
const policy={owner:"10",groupId:"100",alias:"school"};
const fixture=()=>new Backend({owner:"10",token:"test"},policy,class {});
test("full group summary uses a scoped minimal decoder",async()=>{
 const b=fixture();let calls=0;
 b.rpc=async(s,m,q,r,p)=>{calls++;assert.equal(s,"bale.groups.v1.Groups");assert.equal(m,"GetFullGroup");assert.equal(r,"NativeGroupSummary");assert.deepEqual(p,{peer:{group_id:100,access_hash:"7"}});return {full_group:{id:100,title:"School",members_count:{value:42},about:{value:"About"},is_member:{value:true},available_reactions:["👍"]}};};
 const x=await b.groupInfo(g);assert.equal(x.source,"full_group");assert.equal(x.partial,false);assert.equal(x.memberCount,42);assert.equal(calls,1);
});
test("full group retry only uses same group and SDK sentinel",async()=>{
 const b=fixture();const seen=[];b.rpc=async(s,m,q,r,p)=>{seen.push(p.peer);if(seen.length===1)throw Error("rpc");return {full_group:{id:100,title:"School"}};};
 const x=await b.groupInfo(g);assert.equal(x.source,"full_group");assert.deepEqual(seen,[{group_id:100,access_hash:"7"},{group_id:100,access_hash:"1"}]);
});
test("fallback to basic group metadata is partial",async()=>{
 const b=fixture();const calls=[];b.rpc=async(s,m,q,r,p)=>{calls.push(m);if(m==="GetFullGroup")throw Error("rpc");assert.equal(r,"NativeBasicGroupSummary");assert.equal(p.peers.length,1);assert.equal(p.peers[0].group_id,100);return {groups:[{id:999,title:"Other"},{id:100,title:"School",members_count:{value:0},can_send_message:{value:false}}]};};
 const x=await b.groupInfo(g);assert.equal(x.title,"School");assert.equal(x.partial,true);assert.equal(x.source,"basic_group");assert.equal(x.memberCount,0);assert.equal(x.canSend,false);assert.equal(x.about,null);assert.deepEqual(calls,["GetFullGroup","GetFullGroup","LoadGroups"]);
});
test("all RPC failures produce explicit dialog-only metadata",async()=>{
 const b=fixture();let calls=0;b.rpc=async()=>{calls++;throw Error("rpc");};
 const x=await b.groupInfo(g);assert.equal(x.source,"approved_dialog");assert.equal(x.partial,true);assert.equal(x.memberCount,null);assert.equal(calls,4);assert.equal(x.diagnostics.length,4);
});
test("mismatched or nonmember full group is rejected without fallback",async()=>{
 for(const full_group of [{id:999},{id:100,is_member:{value:false}}]){const b=fixture();let calls=0;b.rpc=async()=>{calls++;return {full_group};};await assert.rejects(b.groupInfo(g),/GROUP_METADATA_UNVERIFIED/);assert.equal(calls,1);}
});
test("unapproved group blocked before RPC",async()=>{
 const b=fixture();let calls=0;b.rpc=async()=>{calls++;};await assert.rejects(b.groupInfo({...g,id:"999"}),/GROUP_NOT_APPROVED/);assert.equal(calls,0);
});
