import test from "node:test";
import assert from "node:assert/strict";
import {Backend} from "../backend.mjs";
const group={id:"100",accessHash:"7"},policy={owner:"10",groupId:"100",alias:"school"};
const row={rid:"5",date:1000,sender_uid:10,message:{text_message:{text:"test"}}};
const fixture=()=>new Backend({owner:"10",token:"test"},policy,class {});
test("delete own exact message uses pinned DeleteMessage shape and checks history",async()=>{
 const b=fixture();let calls=0,reserved=0;
 b.target=async(g,ref)=>{assert.equal(ref,"5|1000");return {row,ref:{rid:"5",date:1000}};};
 b.rpc=async(s,m,q,r,p)=>{calls++;assert.equal(m,"DeleteMessage");assert.deepEqual(p,{peer:{type:2,id:100,access_hash:"7"},rids:["5"],dates:{dates:[1000]},just_mine:{value:0}});assert.equal(reserved,1);};
 b.page=async()=>({rows:[]});const x=await b.deleteOwn(group,"5|1000",()=>reserved++);assert.equal(x.status,"delete_acknowledged");assert.equal(calls,1);
});
test("other-owner and unapproved group deletion blocked before reservation or RPC",async()=>{
 const b=fixture();let calls=0;b.target=async()=>({row:{...row,sender_uid:11}});b.rpc=async()=>{calls++;};
 await assert.rejects(b.deleteOwn(group,"5|1000",()=>calls++),/DELETE_OWN_MESSAGES_ONLY/);await assert.rejects(b.deleteOwn({...group,id:"999"},"5|1000",()=>calls++),/GROUP_NOT_APPROVED/);assert.equal(calls,0);
});
test("delete still observed is uncertain and is never retried",async()=>{
 const b=fixture();let calls=0;b.target=async()=>({row,ref:{rid:"5",date:1000}});b.rpc=async()=>{calls++;};b.page=async()=>({rows:[row]});
 const x=await b.deleteOwn(group,"5|1000");assert.equal(x.status,"delivery_unknown");assert.equal(calls,1);
});
