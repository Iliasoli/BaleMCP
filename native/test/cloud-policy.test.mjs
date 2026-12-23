import test from "node:test";
import assert from "node:assert/strict";
import {cloudAllowed,validateCloudWorker} from "../cloud-policy.mjs";
const settings={home:"/var/lib/balemcp-cloud/workers/alpha-a",uid:1001,policy:{owner:"10",groupId:"100",alias:"school"},owner:"10",port:"18101"};
test("cloud worker requires dedicated non-root home, exact account and read-only enrollment",()=>{
 assert.equal(validateCloudWorker(settings),18101);
 for(const extra of [{home:"/home/bale"},{uid:0},{owner:"11"},{port:"18082"},{policy:{...settings.policy,send:true}},{policy:{...settings.policy,eventMonitor:true}},{policy:{...settings.policy,privateChats:[{}]}},{policy:{...settings.policy,channel:{}}}])assert.throws(()=>validateCloudWorker({...settings,...extra}));
});
test("cloud allowlist denies writes, events, login, moderation, drafts and unbounded history",()=>{
 for(const name of ["bale_status","bale_approved_chats","bale_read_recent","bale_group_info"])assert.equal(cloudAllowed(name),true);
 for(const name of ["bale_send_swa","bale_reply_event","bale_remove_member","bale_read_history","bale_search_messages","bale_close","bale_prepare_send","bale_read_event_image","bale_login","__proto__"])assert.equal(cloudAllowed(name),false);
 assert.equal(cloudAllowed("bale_read_recent",{limit:20}),true);
 for(const limit of [0,21,1.5,"20",null])assert.equal(cloudAllowed("bale_read_recent",{limit}),false);
});
