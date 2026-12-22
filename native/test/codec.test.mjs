import test from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {existsSync} from "node:fs";
import {fileURLToPath} from "node:url";
const require=createRequire(import.meta.url);
const installed=existsSync(fileURLToPath(new URL("../.sdk/balejs/dist/core/proto.js",import.meta.url)));
test("pinned SDK codec preserves exact peer, 64-bit RID and reply reference",{skip:!installed},()=>{
 const {encodeMessage,decodeMessage}=require("../.sdk/balejs/dist/core/proto.js");
 const peer={type:2,id:100,access_hash:"9223372036854775807"};
 const input={peer,ex_peer:peer,rid:"9223372036854775806",message:{text_message:{text:"سلام",mentions:[]}},reply_to:{peer,rid:"123",date:{value:1730000000000}}};
 const decoded=decodeMessage("request.SendMessage",encodeMessage("request.SendMessage",input));
 assert.equal(decoded.peer.access_hash,peer.access_hash);
 assert.equal(decoded.ex_peer.access_hash,peer.access_hash);
 assert.equal(decoded.rid,input.rid);
 assert.equal(decoded.message.text_message.text,"سلام");
 assert.equal(decoded.reply_to.date.value,"1730000000000");
});
test("history codec preserves reactions and sender names",{skip:!installed},()=>{
 const {encodeMessage,decodeMessage}=require("../.sdk/balejs/dist/core/proto.js");
 const input={history:[{sender_uid:10,rid:"9",date:1730000000000,message:{text_message:{text:"test"}},reactions:[{code:"👍",users:[10],cardinality:{value:"1"}}]}],users:[{id:10,name:"Test"}]};
 const output=decodeMessage("response.LoadHistory",encodeMessage("response.LoadHistory",input));
 assert.equal(output.history[0].reactions[0].cardinality.value,"1");
 assert.equal(output.users[0].name,"Test");
});

test("group summary decoder ignores unrelated nested fields",{skip:!installed},()=>{
 const {encodeMessage,decodeMessage}=require("../.sdk/balejs/dist/core/proto.js");
 const payload={full_group:{id:100,title:"School",members_count:{value:42},is_member:{value:true},about:{value:"About"},available_reactions:["👍"]}};
 const decoded=decodeMessage("response.NativeGroupSummary",encodeMessage("response.GetFullGroup",payload));
 assert.equal(decoded.full_group.id,100);
 assert.equal(decoded.full_group.members_count.value,42);
 assert.equal(decoded.full_group.is_member.value,true);
 assert.equal(decoded.full_group.about.value,"About");
});
test("basic group summary wire round trip",{skip:!installed},()=>{
 const {encodeMessage,decodeMessage}=require("../.sdk/balejs/dist/core/proto.js");
 const payload={groups:[{id:100,title:"School",members_count:{value:42},is_member:{value:true}}]};
 const d=decodeMessage("response.NativeBasicGroupSummary",encodeMessage("response.NativeLoadGroups",payload));
 assert.equal(d.groups[0].id,100);
 assert.equal(d.groups[0].members_count.value,42);
});

test("native pin, unpin, moderation and edit fields survive the pinned codec",{skip:!installed},()=>{
 const {encodeMessage,decodeMessage}=require("../.sdk/balejs/dist/core/proto.js");
 const ref={rid:"9223372036854775806",date:"1750000000000"};
 for(const [type,payload] of [
  ["request.PinMessages",{message_id:ref,just_mine:false}],
  ["request.UnPinMessages",{message_ids:[ref],all:false}],
  ["struct.Member",{uid:10,is_admin:{value:false},permissions:{pin_message:true,delete_message:true}}],
  ["request.UpdateMessage",{rid:ref.rid,updated_message:{text_message:{text:"سلام"}}}]
 ])assert.deepEqual(decodeMessage(type,encodeMessage(type,payload)),payload);
});
