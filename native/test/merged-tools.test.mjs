import test from "node:test";
import assert from "node:assert/strict";
import {mergedCatalog,routeMerged} from "../merged-tools.mjs";
const groups={
 bale_read_messages:{recent:"bale_read_recent",history:"bale_read_history",search:"bale_search_messages",filter:"bale_filter_messages"},
 bale_members:{list:"bale_group_members",admins:"bale_group_admins",info:"bale_member_info"},
 bale_status:{connection:"bale_status",events:"bale_event_status",writes:"bale_write_status"},
 bale_queue_control:{pause:"bale_pause_queue",resume:"bale_resume_queue",cancel:"bale_cancel_queue"},
 bale_connection_control:{open:"bale_open",close:"bale_close"},
 bale_message_swa:{send:"bale_send_swa",reply:"bale_reply_swa"},
 bale_message_analysis:{activity:"bale_group_activity",repeated:"bale_repeated_messages"}
};
test("every consolidated mode delegates to its exact original handler without discarding arguments",()=>{
 const args={alias:"school",confirm:true,userCommand:"SWA exact human request",messageRef:"1|1000",unexpected:"must not be discarded"};
 for(const [name,modes] of Object.entries(groups))for(const [mode,legacy] of Object.entries(modes)){
  assert.deepEqual(routeMerged(name,{mode,...args}),{name:legacy,args});
 }
 assert.deepEqual(routeMerged("bale_status",{}),{name:"bale_status",args:{}});
 assert.deepEqual(routeMerged("bale_event_status",{}),{name:"bale_event_status",args:{}});
});
test("reject invalid modes and ambiguous prepare requests; preserve plan selection and legacy inputs",()=>{
 for(const mode of ["__proto__","constructor","toString",null,42,{},undefined])assert.throws(()=>routeMerged("bale_read_messages",{mode,alias:"school"}),/INVALID_TOOL_MODE/);
 for(const args of [null,[],42,"bad"])assert.throws(()=>routeMerged("bale_status",args),/INVALID_ARGUMENTS/);
 const batch={alias:"school",batch:{items:[{kind:"send",text:"test"}],intervalSeconds:30}};
 const deletes={alias:"school",messageRefs:["1|1000"],intervalSeconds:30};
 assert.deepEqual(routeMerged("bale_prepare_queue",batch),{name:"bale_prepare_queue",args:batch});
 assert.deepEqual(routeMerged("bale_prepare_queue",deletes),{name:"bale_prepare_bulk_delete",args:deletes});
 assert.throws(()=>routeMerged("bale_prepare_queue",{...batch,...deletes}),/INVALID_QUEUE/);
 assert.throws(()=>routeMerged("bale_prepare_queue",{alias:"school"}),/INVALID_QUEUE/);
 const plan={alias:"school",queueId:"a".repeat(36)};
 assert.deepEqual(routeMerged("bale_queue_status",plan),{name:"bale_queue_plan",args:plan});
});
test("50 legacy descriptors become 36 unique exposed tools with conservative mutation annotations",()=>{
 const original=["bale_guard_help","bale_prepare_delete_range","bale_delete_range_preview","bale_start_delete_range","bale_write_status","bale_pause_queue","bale_resume_queue","bale_queue_plan","bale_discard_draft","bale_prepare_bulk_delete","bale_filter_messages","bale_repeated_messages","bale_moderation_status","bale_group_admins","bale_member_info","bale_prepare_message_change","bale_execute_message_change","bale_event_status","bale_read_event_image","bale_recent_events","bale_open","bale_status","bale_approved_chats","bale_read_recent","bale_read_history","bale_group_info","bale_group_members","bale_read_pinned","bale_search_messages","bale_group_activity","bale_poll_details","bale_prepare_poll","bale_execute_poll","bale_close","bale_message_details","bale_prepare_remove_member","bale_remove_member","bale_prepare_queue","bale_start_queue","bale_queue_status","bale_cancel_queue","bale_prepare_mentions","bale_send_mentions","bale_prepare_send","bale_send_approved","bale_send_swa","bale_reply_event","bale_reply_swa","bale_prepare_action","bale_execute_action"].map(name=>({name,description:name,inputSchema:{type:"object",properties:{},required:[],additionalProperties:false},annotations:{readOnlyHint:true,destructiveHint:false}}));
 const catalog=mergedCatalog(original);
 assert.equal(catalog.length,36);assert.equal(new Set(catalog.map(t=>t.name)).size,36);
 for(const [name,modes] of Object.entries(groups)){
  const t=catalog.find(t=>t.name===name);assert.ok(t);
  assert.deepEqual(t.inputSchema.properties.mode.enum,Object.keys(modes));
  for(const old of Object.values(modes))if(old!==name)assert.ok(!catalog.some(t=>t.name===old));
 }
 for(const name of ["bale_queue_control","bale_connection_control","bale_message_swa"]){
  const t=catalog.find(t=>t.name===name);assert.equal(t.annotations.readOnlyHint,false);assert.equal(t.annotations.destructiveHint,true);
 }
 for(const name of ["bale_start_queue","bale_start_delete_range","bale_prepare_poll","bale_execute_poll","bale_prepare_remove_member","bale_remove_member","bale_reply_event","bale_read_event_image"])assert.ok(catalog.some(t=>t.name===name));
});
