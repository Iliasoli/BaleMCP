import test from "node:test";
import assert from "node:assert/strict";
import {resolveObservedNames,contentMetadata,searchRows,activity} from "../enrichment.mjs";
test("only observed senders are requested and unrequested response users are filtered",async()=>{
 const names=await resolveObservedNames([{sender_uid:11},{sender_uid:12}],{users:[{id:11,name:"A"},{id:99,name:"Other"}],user_peers:[{uid:12,access_hash:"9223372036854775807"}]},async(_s,m,_q,_r,p)=>{
 assert.equal(m,"LoadUsers");assert.deepEqual(p.user_peers,[{uid:12,access_hash:"9223372036854775807"}]);return {users:[{id:12,name:"B"},{id:99,name:"Other"}]};
 });
 assert.deepEqual([...names],[["11","A"],["12","B"]]);
});
test("lookup failure preserves existing names",async()=>{const n=await resolveObservedNames([{sender_uid:11},{sender_uid:12}],{users:[{id:11,name:"A"}]},async()=>{throw Error("offline")});assert.equal(n.get("11"),"A");assert.equal(n.has("12"),false);});
test("media metadata never returns access hashes or download URLs",()=>{const d=contentMetadata({message:{document_message:{access_hash:"secret",file_id:123,name:"a.jpg",ext:{document_ex_photo:{}},caption:{text:"Hello"}}}});assert.equal(d.kind,"photo");assert.equal(d.caption,"Hello");assert.equal("access_hash" in d,false);assert.equal("file_id" in d,false);});
test("bounded search matches captions and case-insensitive text",()=>{const rows=[{message:{text_message:{text:"Hello"}}},{message:{document_message:{caption:{text:"hello"}}}},{message:{text_message:{text:"bye"}}}];assert.equal(searchRows(rows,"HELLO").length,2);});
test("activity counts observed messages, not group members",()=>{const a=activity([{sender_uid:1,message:{text_message:{text:"x"}}},{sender_uid:2,message:{sticker_message:{}}}],new Map([["1","A"]]),"1");assert.equal(a.outgoing,1);assert.equal(a.other,1);assert.equal(a.participants.length,2);assert.equal(a.partial,true);});

test("missing hash fallback only queries unresolved observed senders",async()=>{
 const calls=[];const names=await resolveObservedNames([{sender_uid:11},{sender_uid:12}],{},async(_s,_m,_q,_r,p)=>{calls.push(p.user_peers);return {users:calls.length===1?[{id:11,name:"A"}]:[{id:12,name:"B"}]};});
 assert.deepEqual(calls,[[{uid:11,access_hash:"1"},{uid:12,access_hash:"1"}],[{uid:12,access_hash:"0"}]]);
 assert.equal(names.get("12"),"B");
});
