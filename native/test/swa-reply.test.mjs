import test from "node:test";
import assert from "node:assert/strict";
import {swaReplyCommand,swaCommand,authorizeSwaReply} from "../policy.mjs";
const policy={send:true,swa:true,swaReplies:true};
const a={kind:"reply",messageRef:"5|1730000000000",text:"hello"};
test("explicit current SWA reply prefix required",()=>{for(const x of ["SWA reply: say hello","SWA reply to the last message"])assert.equal(swaReplyCommand(x),true);for(const x of ["SWA reply","SWA reply:","SWA reply:   ","SWA send hello","quote SWA reply: hello","swa reply: hello","SWA replyLater hello"])assert.equal(swaReplyCommand(x),false);});
test("reply prefix cannot use ordinary plain send tool",()=>{assert.equal(swaCommand("SWA reply: hello"),false);assert.equal(swaCommand("SWA reply to last"),false);assert.equal(swaCommand("SWA hello"),true);});
test("SWA reply requires all three local opt-ins",()=>{for(const k of ["send","swa","swaReplies"])assert.throws(()=>authorizeSwaReply({...policy,[k]:false},"SWA reply: hello",a));assert.throws(()=>authorizeSwaReply({send:true,swa:true},"SWA reply: hello",a),/SWA_REPLIES_NOT_ENABLED/);});
test("only reply action is authorized, exact reference and text checked",()=>{assert.deepEqual(authorizeSwaReply(policy,"SWA reply: hello",a),a);for(const bad of [{...a,kind:"reaction"},{...a,text:""},{...a,messageRef:"latest"},{...a,extra:true}])assert.throws(()=>authorizeSwaReply(policy,"SWA reply: hello",bad));assert.throws(()=>authorizeSwaReply(policy,"reply hello",a),/EXPLICIT_SWA_REPLY_REQUIRED/);});

test("SWA reply accepts dictation punctuation and explicit reply synonyms",()=>{
 for(const x of ["SWA, reply to the latest message","SWA: reply to the latest message","SWA ، جواب بده","SWA، پاسخ بده","SWA — Reply to him","SWA comma reply to him","SWA, answer his question","SWA; respond to him","SWA, reply, say hello","SWA, REPLY to him"]) {
  assert.equal(swaReplyCommand(x),true,x);assert.equal(swaCommand(x),false,x);
 }
});
test("SWA plain send accepts punctuation but not empty or embedded authorization",()=>{
 for(const x of ["SWA, hello","SWA: سلام","SWA، سلام","SWA comma send hello"])assert.equal(swaCommand(x),true,x);
 for(const x of ["SWA,","SWA:  ","SWA —","SWA, reply","SWA, reply: ,","not SWA, reply to him","SWAX, reply to him","\"SWA, reply to him\"","swa, reply to him"]) {
  assert.equal(swaReplyCommand(x),false,x);assert.equal(swaCommand(x),false,x);
 }
});
