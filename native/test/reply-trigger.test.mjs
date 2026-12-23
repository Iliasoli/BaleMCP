import test from "node:test";
import assert from "node:assert/strict";
import {callsDot,quotedReference,replyTrigger,resolveReplyTrigger} from "../reply-trigger.mjs";
const now=1797924000000,policy={groupId:"100",owner:"10"};
const row={rid:"5",date:now,sender_uid:20,message:{text_message:{text:"hello"}}};
const quote={quoted_peer:{type:2,id:100},message_id:{value:"-6"},message_date:now-1000};
const owner={rid:"-6",date:now-1000,sender_uid:10};
test("standalone bilingual calls are case-insensitive and accept punctuation",()=>{
 for(const t of ["dot","DOT!","Hey, Dot?","@dot","دات","سلام دات، خوبی؟","@دات"])assert.equal(callsDot(t),true,t);
 for(const t of ["hello","dotnet","adot","dot2","dot_user","داتم","دات‌من","https://example.com/dot","dot@example.com",""])assert.equal(callsDot(t),false,t);
});
test("only exact same-group quote of enrolled account matches",()=>{
 const quoted={...row,quoted_message:quote};
 assert.equal(quotedReference(quoted,policy),"-6|"+(now-1000));
 assert.equal(replyTrigger(quoted,policy,owner),"reply_to_account");
 assert.equal(replyTrigger(quoted,policy,{...owner,sender_uid:21}),"none");
 assert.equal(replyTrigger(quoted,policy,{...owner,date:now-999}),"none");
 for(const q of [{...quote,quoted_peer:{type:1,id:100}},{...quote,quoted_peer:{type:2,id:101}},{...quote,message_date:now+1},{...quote,message_id:{value:"5"},message_date:now}]){
  assert.equal(quotedReference({...row,quoted_message:q},policy),null);
 }
});
test("ordinary chatter and name calls need no extra history query",async()=>{
 let calls=0;const lookup=async()=>{calls++;return {row:owner};};
 assert.equal((await resolveReplyTrigger(row,policy,lookup)).trigger,"none");
 assert.equal((await resolveReplyTrigger({...row,message:{text_message:{text:"دات سلام"}},quoted_message:quote},policy,lookup)).trigger,"name");
 assert.equal(calls,0);
 assert.equal((await resolveReplyTrigger({...row,quoted_message:quote},policy,lookup)).trigger,"reply_to_account");
 assert.equal(calls,1);
});
test("missing quote fails closed; transient upstream error is not swallowed",async()=>{
 const q={...row,quoted_message:quote};
 assert.equal((await resolveReplyTrigger(q,policy,async()=>{throw Object.assign(Error("missing"),{code:"MESSAGE_NOT_FOUND_IN_GROUP"});})).trigger,"none");
 await assert.rejects(resolveReplyTrigger(q,policy,async()=>{throw Object.assign(Error("offline"),{code:"BALE_RPC_FAILED_LOADHISTORY"});}),/offline/);
});
