import test from "node:test";
import assert from "node:assert/strict";
import {privateCandidates} from "../policy.mjs";
import {Backend} from "../backend.mjs";
const owner="10",policy={owner,groupId:"100",alias:"school",privateChats:[{alias:"friend",id:"20"}]};
const fixture={dialogs:[{peer:{type:1,id:20},ex_info:{ex_peer_type:1}}],users:[{id:20,access_hash:"123",name:"Friend"}],user_peers:[{uid:20,access_hash:"123"}]};
test("personal dialogs must be explicitly typed with exact unambiguous hash",()=>{
 assert.deepEqual(privateCandidates(fixture,owner),[{id:"20",accessHash:"123",peerType:1,title:"Friend"}]);
 for(const d of [{peer:{type:2,id:20},ex_info:{ex_peer_type:1}},{peer:{type:1,id:20},ex_info:{ex_peer_type:4}},{peer:{type:1,id:20}},{peer:{type:1,id:10},ex_info:{ex_peer_type:1}}])assert.deepEqual(privateCandidates({...fixture,dialogs:[d]},owner),[]);
 assert.deepEqual(privateCandidates({...fixture,users:[{id:20,access_hash:"124"}]},owner),[]);
 assert.deepEqual(privateCandidates({...fixture,users:[{id:20,access_hash:"123",is_bot:{value:true}}]},owner),[]);
 assert.deepEqual(privateCandidates({...fixture,users:[{id:20,access_hash:"123",is_deleted:{value:true}}]},owner),[]);
});
test("private history uses exact peer type and no group or arbitrary alias authorization",async()=>{
 const b=new Backend({owner,token:"test"},policy,class {});
 b.groups=async(id,titles,kind)=>{assert.equal(id,"20");assert.equal(kind,"private");return privateCandidates(fixture,owner);};
 const g=await b.privateDialog("friend");assert.equal(g.id,"20");assert.deepEqual(b.peer(g),{type:1,id:20,access_hash:"123"});
 await assert.rejects(b.group("friend"),/GROUP_NOT_APPROVED/);
 await assert.rejects(b.privateDialog("stranger"),/PRIVATE_CHAT_NOT_APPROVED/);
 b.groups=async()=>[];await assert.rejects(b.privateDialog("friend"),/PRIVATE_DIALOG_UNVERIFIED/);
});
