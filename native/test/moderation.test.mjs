import test from "node:test";
import assert from "node:assert/strict";
import {Backend} from "../backend.mjs";
const g={id:"100",accessHash:"7"},policy={owner:"10",groupId:"100",alias:"school"};
const fixture=()=>new Backend({owner:"10",token:"test"},policy,class {});
const roster={members:[{userId:"10",isAdmin:true,canKick:true},{userId:"11",displayName:"Member",isAdmin:false}],partial:true};
test("remove exact approved member using pinned kick RPC and recheck roster",async()=>{
 const b=fixture();let calls=0,reserved=0;
 b.groupMembers=async(g,n,moderation)=>moderation?roster:{members:[{userId:"10"}],partial:false};
 b.rpc=async(s,m,q,r,p)=>{calls++;assert.equal(m,"KickUser");assert.equal(s,"bale.groups.v1.Groups");assert.deepEqual(p.group_peer,{group_id:100,access_hash:"7"});assert.deepEqual(p.user,{uid:11,access_hash:"1"});assert.equal(reserved,1);};
 const x=await b.removeMember(g,"11",()=>reserved++);assert.equal(x.status,"removal_verified");assert.equal(calls,1);
});
test("deny self, other group, unknown member, known admin and unverified moderator",async()=>{
 const b=fixture();let calls=0;b.rpc=async()=>{calls++;};b.groupMembers=async()=>roster;
 await assert.rejects(b.removeMember(g,"10"),/CANNOT_REMOVE_SELF/);await assert.rejects(b.removeMember({...g,id:"99"},"11"),/GROUP_NOT_APPROVED/);await assert.rejects(b.removeMember(g,"99"),/MEMBER_NOT_VERIFIED/);
 b.groupMembers=async()=>({members:[roster.members[0],{userId:"11",isAdmin:true}]});await assert.rejects(b.removeMember(g,"11"),/PROTECTED_ADMIN_TARGET/);
 b.groupMembers=async()=>({members:[{userId:"10",isAdmin:false,canKick:false},roster.members[1]]});await assert.rejects(b.removeMember(g,"11"),/KICK_PERMISSION_UNVERIFIED/);assert.equal(calls,0);
});
test("partial roster does not prove removal and still-observed target stops without retry",async()=>{
 const b=fixture();let calls=0;b.rpc=async()=>{calls++;};b.groupMembers=async(g,n,mod)=>mod?roster:{members:[],partial:true};
 assert.equal((await b.removeMember(g,"11")).status,"removal_acknowledged");
 b.groupMembers=async()=>roster;assert.equal((await b.removeMember(g,"11")).status,"delivery_unknown");assert.equal(calls,2);
});
test("permission metadata is internal and public roster shape unchanged",async()=>{
 const b=fixture();b.rpc=async(s,m)=>m==="LoadMembers"?{members:[{uid:10,is_admin:{value:true},permissions:{kick_user:true}}]}:{users:[{id:10,name:"Owner"}]};
 assert.deepEqual((await b.groupMembers(g)).members,[{userId:"10",displayName:"Owner"}]);assert.deepEqual((await b.groupMembers(g,100,true)).members,[{userId:"10",isAdmin:true,canKick:true,displayName:"Owner"}]);
});

test("malformed roster row does not block a verified target on the next page",async()=>{
 const b=fixture();let kicks=0,removed=false,approvals=0;
 b.rpc=async(s,m,q,r,p)=>{
  if(m==="LoadMembers")return p.next?{members:removed?[]:[{uid:11,is_admin:{}}]}:{members:[{uid:10,is_admin:{value:true},permissions:{kick_user:true}},{uid:0}],next:Buffer.from("next")};
  if(m==="LoadUsers")return {users:[]};
  assert.equal(m,"KickUser");assert.equal(p.user.uid,11);assert.equal(approvals,1);kicks++;removed=true;
 };
 assert.equal((await b.removalTarget(g,"11")).isAdmin,false);
 const x=await b.removeMember(g,"11",()=>approvals++);
 assert.equal(kicks,1);assert.equal(x.status,"removal_acknowledged");assert.equal(x.verification,"absent_from_partial_roster");
});
test("partial roster never authorizes an unknown role or missing member",async()=>{
 const b=fixture();let kicks=0;
 b.rpc=async(s,m)=>{if(m==="LoadMembers")return {members:[{uid:10,is_admin:{value:true},permissions:{kick_user:true}},{uid:0},{uid:11},{uid:12,is_admin:{value:true}}]};if(m==="LoadUsers")return {users:[]};if(m==="GetFullGroup")return {full_group:{id:100,members:[]}};if(m==="KickUser")kicks++;};
 await assert.rejects(b.removeMember(g,"11"),/MEMBER_ROLE_UNVERIFIED/);
 await assert.rejects(b.removeMember(g,"12"),/PROTECTED_ADMIN_TARGET/);
 await assert.rejects(b.removeMember(g,"99"),/MEMBER_NOT_VERIFIED/);
 assert.equal(kicks,0);
});

test("missing exact UID can be verified by a second scoped group lookup",async()=>{
 const b=fixture();let kicked=0,approved=0,removed=false,queries=0;
 b.rpc=async(s,m,q,r,p)=>{
  if(m==="LoadMembers"){
   if(p.condition){assert.equal(p.condition.query,"11");queries++;return {members:[]};}
   return {members:[{uid:10,is_admin:{value:true},permissions:{kick_user:true}},{uid:0}]};
  }
  if(m==="GetFullGroup"){assert.equal(r,"NativeGroupMemberLookup");assert.equal(p.peer.group_id,100);return {full_group:{id:100,owner_uid:10,members:removed?[]:[{uid:11,is_admin:{value:false}}]}};}
  if(m==="LoadUsers")return {users:[{id:11,name:"Member"}]};
  if(m==="KickUser"){assert.equal(approved,1);assert.equal(p.user.uid,11);kicked++;removed=true;return {};}
  throw Error("unexpected RPC");
 };
 const target=await b.removalTarget(g,"11");assert.equal(target.source,"full_group_members");assert.equal(target.isAdmin,false);
 const result=await b.removeMember(g,"11",()=>approved++);assert.equal(result.status,"removal_acknowledged");assert.equal(kicked,1);assert.ok(queries>=2);
});
test("alternate member lookup rejects wrong group, missing ID, and protected or ambiguous role",async()=>{
 const b=fixture();let kicked=0,full={id:999,members:[{uid:11,is_admin:{}}]},searched=[];
 b.rpc=async(s,m,q,r,p)=>{
  if(m==="LoadMembers")return p.condition?{members:searched}:{members:[{uid:10,is_admin:{value:true},permissions:{kick_user:true}},{uid:0}]};
  if(m==="GetFullGroup")return {full_group:full};
  if(m==="LoadUsers")return {users:[]};
  if(m==="KickUser")kicked++;
 };
 await assert.rejects(b.removeMember(g,"11"),/MEMBER_NOT_VERIFIED/);
 full={id:100,owner_uid:11,members:[]};searched=[{uid:11,is_admin:{}}];
 await assert.rejects(b.removeMember(g,"11"),/PROTECTED_ADMIN_TARGET/);
 full={id:100,owner_uid:10,members:[{uid:11}]};
 await assert.rejects(b.removeMember(g,"11"),/MEMBER_ROLE_UNVERIFIED/);
 assert.equal(kicked,0);
});
