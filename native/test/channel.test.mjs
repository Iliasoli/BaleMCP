import test from "node:test";
import assert from "node:assert/strict";
import {Backend} from "../backend.mjs";
const policy={owner:"10",groupId:"100",alias:"school",channel:{id:"200",alias:"news"}};
const b=()=>new Backend({owner:"10",token:"test"},policy,class {});
test("channel requires exact enrollment, channel type and positive current membership",async()=>{
 const x=b();let calls=0;
 x.groups=async(id,titles,kind)=>{assert.equal(id,"200");assert.equal(kind,"channel");return [{id:"200",accessHash:"7"}];};
 x.rpc=async(s,m,q,r,p)=>{calls++;assert.equal(m,"GetFullGroup");assert.equal(p.peer.group_id,200);return {full_group:{id:200,is_member:{value:true}}};};
 assert.equal((await x.channel("news")).id,"200");assert.equal(calls,1);
 await assert.rejects(x.channel("other"),/CHANNEL_NOT_APPROVED/);
 await assert.rejects(x.group("news"),/GROUP_NOT_APPROVED/);
 for(const full_group of [{id:200},{id:200,is_member:{value:false}},{id:999,is_member:{value:true}}]){
  x.rpc=async()=>({full_group});await assert.rejects(x.channel("news"),/CHANNEL_MEMBERSHIP_UNVERIFIED/);
 }
});
