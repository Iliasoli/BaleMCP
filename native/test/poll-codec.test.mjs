import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {existsSync} from "node:fs";
import {fileURLToPath} from "node:url";
const require=createRequire(import.meta.url);
const path=fileURLToPath(new URL("../.sdk/balejs/dist/core/proto.js",import.meta.url));
test("poll schema wire round trip",{skip:!existsSync(path)},()=>{
 const {encodeMessage,decodeMessage}=require(path);
 const data={poll_message:{question:"Test",options:[{id:1,text:"A"},{id:2,text:"B"}],is_anonymous:true,type:1},create_at:1234,expeer:{type:2,id:7,access_hash:"1"}};
 const d=decodeMessage("request.NativeCreatePoll",encodeMessage("request.NativeCreatePoll",data));
 assert.equal(d.poll_message.question,"Test");assert.equal(d.poll_message.options[1].id,2);assert.equal(d.poll_message.type,1);// The pinned SDK intentionally decodes int64 fields as strings.
 assert.equal(d.expeer.id,"7");
 assert.equal(d.expeer.access_hash,"1");
 assert.equal(d.create_at,"1234");
});

test("poll publish SendMessage wire round trip preserves exact int64 poll id",{skip:!existsSync(path)},()=>{
 const {encodeMessage,decodeMessage}=require(path);
 const data={peer:{type:2,id:7,access_hash:"1"},ex_peer:{type:2,id:7,access_hash:"1"},rid:"1234567890123456789",message:{poll_message:{question:"Choose",options:[{id:1,text:"A"},{id:2,text:"B"}],is_anonymous:true,type:0,poll_id:"1238147781942738946"}}};
 const d=decodeMessage("request.SendMessage",encodeMessage("request.SendMessage",data));
 assert.equal(d.rid,data.rid);assert.equal(d.message.poll_message.poll_id,data.message.poll_message.poll_id);assert.equal(d.message.poll_message.options[1].text,"B");assert.equal(d.message.poll_message.is_anonymous,true);
});

test("published poll result envelope survives real protobuf round trip",{skip:!existsSync(path)},()=>{
 const {encodeMessage,decodeMessage}=require(path);
 const data={peer:{type:2,id:7,access_hash:"1"},ex_peer:{type:2,id:7,access_hash:"1"},rid:"1234567890123456789",message:{poll_message:{question:"Choose",options:[{id:1,text:"A"},{id:2,text:"B"}],is_anonymous:false,type:0,poll_id:"1238147781942738946",result:{poll_id:"1238147781942738946",is_closed:false,voters_count:0,option_results:[{option_id:1,votes_count:0},{option_id:2,votes_count:0}]}}}};
 const d=decodeMessage("request.SendMessage",encodeMessage("request.SendMessage",data));
 assert.equal(d.message.poll_message.result.poll_id,data.message.poll_message.poll_id);
 assert.deepEqual(d.message.poll_message.result.option_results.map(x=>x.option_id),[1,2]);
 assert.equal(d.message.poll_message.result.is_closed??false,false);
});
