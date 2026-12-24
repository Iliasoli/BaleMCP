import test from "node:test";
import assert from "node:assert/strict";
import {normalizeStatement,statementWizard,statementReadAllowed} from "./policy.mjs";
test("permissions enforce dependencies and preserve original",()=>{const p={alias:"school",send:false,swa:true,swaReplies:true,autoReplies:true,eventMonitor:false,eventCallbackHost:"test.example",eventImages:true,eventGifs:true,channels:[{alias:"news",id:"2",events:true,images:true,gifs:true}]};const q=normalizeStatement(p);assert.equal(q.swa,false);assert.equal(q.autoReplies,false);assert.equal(q.eventGifs,false);assert.equal(q.channels[0].events,false);assert.equal(p.channels[0].events,true);assert.equal(q.eventCallbackHost,null);});
test("Codex read-only catalog excludes every write and draft",()=>{for(const n of ["bale_reply_event","bale_message_swa","bale_prepare_send","bale_execute_action","bale_connection_control","bale_queue_control","bale_remove_member","bale_read_recent"])assert.equal(statementReadAllowed(n),false);assert.equal(statementReadAllowed("bale_read_messages"),true);});
test("canceled permission wizard does not mutate prior policy",async()=>{const p={alias:"school",send:false,channels:[],privateChats:[]};let calls=0;const q=await statementWizard({policy:p,ask:async()=>"",print:()=>{},validHost:()=>false,verifyGroup:async()=>calls++,verifyChannel:async()=>{throw Error("unexpected")}});assert.equal(q,null);assert.equal(calls,1);assert.deepEqual(p,{alias:"school",send:false,channels:[],privateChats:[]});});

test("optional channel enrollment is verified and committed only on final approval",async()=>{
 const p={alias:"school",groupId:"1",owner:"99",send:false,channels:[],privateChats:[]};
 const answers=["y","1","news","y",...Array(2).fill(""),"APPLY STATEMENT"];let verified=0;
 const ask=async label=>{if(label.startsWith("Add channels"))return "y";if(label.startsWith("Select channel"))return "1";if(label.startsWith("Unique alias"))return "news";if(label.startsWith("Authorize read-only"))return "y";if(label.startsWith("Type APPLY"))return "APPLY STATEMENT";return "";};
 const q=await statementWizard({policy:p,ask,print:()=>{},validHost:()=>false,verifyGroup:async()=>{},verifyChannel:async()=>{throw Error("new source already verified")},listChannels:async()=>[{id:"2",title:"News"}],verifyNewChannel:async c=>{verified++;return c;}});
 assert.equal(verified,1);assert.deepEqual(p.channels,[]);assert.equal(q.channels[0].alias,"news");assert.equal(q.channels[0].events,false);
});
