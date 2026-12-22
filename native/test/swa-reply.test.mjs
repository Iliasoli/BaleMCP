import test from "node:test";
import assert from "node:assert/strict";
import {swaReplyCommand,swaCommand,authorizeSwaReply} from "../policy.mjs";
const policy={send:true,swa:true,swaReplies:true};
const a={kind:"reply",messageRef:"5|1730000000000",text:"hello"};
test("same standalone SWA token is recognized by both text tools",()=>{
 for(const x of ["SWA tell Arshia hello","SWA, جواب آرشیا رو بده","SWA, tell him I agree","SWA: reply to him","SWA answer him","SWA say hello"]){assert.equal(swaCommand(x),true,x);assert.equal(swaReplyCommand(x),true,x);}
});
test("no required second keyword in reply authorization",()=>{assert.deepEqual(authorizeSwaReply(policy,"SWA, tell Arshia I agree",a),a);});
test("SWA reply requires all three local opt-ins",()=>{for(const k of ["send","swa","swaReplies"])assert.throws(()=>authorizeSwaReply({...policy,[k]:false},"SWA, tell him hello",a));assert.throws(()=>authorizeSwaReply({send:true,swa:true},"SWA, tell him hello",a),/SWA_REPLIES_NOT_ENABLED/);});
test("only reply action is authorized, exact reference and text checked",()=>{assert.deepEqual(authorizeSwaReply(policy,"SWA, tell him hello",a),a);for(const bad of [{...a,kind:"reaction"},{...a,text:""},{...a,messageRef:"latest"},{...a,extra:true}])assert.throws(()=>authorizeSwaReply(policy,"SWA, tell him hello",bad));assert.throws(()=>authorizeSwaReply(policy,"reply hello",a),/EXPLICIT_SWA_REPLY_REQUIRED/);});
test("SWA prefix accepts dictation punctuation",()=>{for(const x of ["SWA, tell him hello","SWA: tell him hello","SWA ، جواب بده","SWA، سلام","SWA — tell him hello","SWA comma tell him hello","SWA; tell him hello","SWA, comma, tell him hello"]){assert.equal(swaReplyCommand(x),true,x);assert.equal(swaCommand(x),true,x);}});
test("empty, quoted and nonstandalone SWA rejected",()=>{for(const x of ["SWA","SWA,","SWA:  ","SWA —","SWA comma","SWA comma,","SWAX, reply to him","\"SWA, reply to him\"","swa, reply to him"]){assert.equal(swaReplyCommand(x),false,x);assert.equal(swaCommand(x),false,x);}});

test("SWA is recognized anywhere including Persian and punctuation",()=>{for(const x of ["SWA متن را بفرست","متن را بفرست SWA","متن را بفرست، SWA","متن رو SWA بفرست","متن را بفرست (SWA)","tell Arshia SWA I agree","send it, SWA!"]){assert.equal(swaCommand(x),true,x);assert.equal(swaReplyCommand(x),true,x);}});
test("standalone boundaries and quoted examples",()=>{for(const x of ["XSWA send it","SWAX send it","_SWA send it","SWA2 send it","سلامSWA بفرست","send it «SWA»","send it \"SWA\"","send it "+String.fromCharCode(96)+"SWA"+String.fromCharCode(96)])assert.equal(swaCommand(x),false,x);});
