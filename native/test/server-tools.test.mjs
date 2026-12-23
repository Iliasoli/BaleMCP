import test from "node:test";
import assert from "node:assert/strict";
import {existsSync,mkdtempSync,mkdirSync,writeFileSync,rmSync,readFileSync} from "node:fs";
import {setTimeout as wait} from "node:timers/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {Client} from "@modelcontextprotocol/sdk/client/index.js";
import {StdioClientTransport} from "@modelcontextprotocol/sdk/client/stdio.js";

const installed=existsSync(new URL("../.sdk/balejs/dist/index.js",import.meta.url));
test("stdio catalog and approval lifecycle with isolated state and simulated Bale",{skip:!installed,timeout:15000},async t=>{
 const home=mkdtempSync(join(tmpdir(),"bale-tools-"));
 const client=new Client({name:"offline",version:"1"});
 t.after(async()=>{await client.close();rmSync(home,{recursive:true,force:true});});
 const dir=join(home,".balemcp-native"),state=join(dir,"state.json");
 mkdirSync(dir,{mode:0o700});
 const alias="school",owner="10";
 writeFileSync(state,JSON.stringify({v:1,journal:[],session:{owner,token:"fake.fake.fake"},
  policy:{owner,alias,groupId:"100",send:true,swa:false,queue:true,moderation:true,messageTools:true,rangeDelete:true,writeSeconds:5}}),{mode:0o600});
 const preload=join(home,"fixture.mjs");
 writeFileSync(preload,`
  import {Backend} from "${new URL("../backend.mjs",import.meta.url).href}";
  const row={rid:"1",date:1001,sender_uid:10,message:{text_message:{text:"test"}}};
  Backend.prototype.open=async()=>{throw Error("transport disabled");};
  Backend.prototype.group=async()=>({id:"100",accessHash:"7"});
  Backend.prototype.groupMembers=async()=>({members:[{userId:"20",displayName:null},{userId:"21",displayName:null}],partial:true});
  let changed=false;
  Backend.prototype.page=async(g,date,n,names)=>{
   if(date===2001)return {rows:[{rid:"20",date:2000,sender_uid:20,message:{text_message:{text:names?"original":"edited"}}}],names:new Map()};
   if(names===false&&!changed){
    row.message.text_message.text="changed";
    changed=true;
   }
   return {rows:[row,{rid:"8",date:1000,sender_uid:10,message:{poll_message:{question:"poll"}}}],names:new Map()};
  };
  Backend.prototype.rpc=async(s,m,q,r,p)=>{
   if(m!=="UpdateMessage")throw Error("unexpected operation");
   row.message=p.updated_message;
  };
 `);
 await client.connect(new StdioClientTransport({command:process.execPath,
  args:["--import",preload,fileURLToPath(new URL("../server.mjs",import.meta.url))],
  env:{HOME:home,USERPROFILE:home}}));
 const {tools}=await client.listTools();
 assert.equal(new Set(tools.map(t=>t.name)).size,36);
 assert.equal(tools.length,36);
 for(const n of ["bale_read_messages","bale_members","bale_status","bale_queue_control","bale_message_swa","bale_connection_control","bale_message_analysis"])assert.ok(tools.some(t=>t.name===n));
 for(const n of ["bale_read_recent","bale_event_status","bale_prepare_bulk_delete","bale_send_swa","bale_pause_queue"])assert.ok(!tools.some(t=>t.name===n));
 assert.ok(tools.some(t=>t.name==="bale_read_event_image"));
 const noImage=await client.callTool({name:"bale_read_event_image",arguments:{alias,eventId:"evt_"+"a".repeat(64)}});
 assert.equal(JSON.parse(noImage.content[0].text).error,"EVENT_IMAGES_NOT_ENABLED");
 assert.equal(tools.find(t=>t.name==="bale_prepare_queue").inputSchema.properties.intervalSeconds.minimum,5);
 async function call(name,args={}){
  const result=await client.callTool({name:"bale_"+name,arguments:{alias,...args}});
  return JSON.parse(result.content[0].text);
 }
 const guide=await client.callTool({name:"bale_guard_help",arguments:{}});
 assert.match(JSON.parse(guide.content[0].text).help,/قفل گروه/);
 assert.equal((await call("status",{mode:"writes"})).minIntervalSeconds,5);
 assert.equal((await call("write_status")).minIntervalSeconds,5); // legacy compatibility
 assert.equal((await call("read_messages",{mode:"recent",limit:51})).error,"INVALID_ARGUMENTS");
 assert.equal((await call("members",{mode:"info"})).error,"INVALID_ARGUMENTS");
 assert.equal((await call("queue_control",{mode:"resume",queueId:"a".repeat(36)})).error,"INVALID_ARGUMENTS");
 assert.equal((await call("message_swa",{mode:"reply",text:"test",userCommand:"SWA test"})).error,"INVALID_ARGUMENTS");
 assert.equal((await call("write_status",{alias:"wrong"})).error,"GROUP_NOT_APPROVED");
 const source={messageRef:"20|2000",text:"سلام"};
 const mention=await call("prepare_mentions",source);
 assert.deepEqual(mention.action.userIds,["20"]);
 assert.equal(mention.target.source.senderName,null);
 assert.equal(mention.action.scope,"selected");
 assert.equal((await call("prepare_mentions",{...source,userIds:["21"]})).error,"AMBIGUOUS_MENTION_TARGET");
 assert.equal((await call("send_mentions",{draftId:mention.draftId,approvedAction:mention.action,confirm:true})).error,"MENTION_SOURCE_CHANGED");
 const plain={items:[{kind:"send",text:"test queue"}],intervalSeconds:5};
 const planned=await call("prepare_queue",{batch:plain});
 assert.equal(planned.action.delaySeconds,0);
 assert.equal(planned.approval.scope,"entire_exact_batch");
 assert.equal(planned.approval.perItemApproval,false);
 assert.equal((await call("start_queue",{draftId:planned.draftId,approvedBatch:{...plain,delaySeconds:1},confirm:true})).error,"DRAFT_MISMATCH_OR_EXPIRED");
 // Use a delayed draft to test start without a live write.
 const delayed=await call("prepare_queue",{batch:{...plain,delaySeconds:120}});
 const delayStart=await call("start_queue",{draftId:delayed.draftId,approvedBatch:delayed.action,confirm:true});
 assert.equal(delayStart.status,"running");
 assert.equal((await call("cancel_queue",{queueId:delayStart.queueId})).status,"cancelled");
 assert.equal((await call("discard_draft",{draftId:planned.draftId})).discarded,true);
 assert.equal(JSON.parse(readFileSync(state,"utf8")).journal.length,0);
 const bulk={messageRefs:["1|1001"],intervalSeconds:5,delaySeconds:120};
 const draft=await call("prepare_queue",bulk);
 assert.equal(draft.target.deletionTargets[0].text,"test");
 const start={draftId:draft.draftId,approvedBatch:draft.action,confirm:true};
 assert.equal((await call("start_queue",{...start,approvedBatch:{...draft.action,delaySeconds:0}})).error,"DRAFT_MISMATCH_OR_EXPIRED");
 const key={queueId:(await call("start_queue",start)).queueId};
 assert.equal((await call("queue_control",{...key,mode:"pause"})).status,"paused");
 assert.equal((await call("queue_status",key)).remainingItems.length,1);
 assert.equal((await call("queue_control",{...key,mode:"resume",confirm:true})).status,"running");
 assert.equal((await call("queue_control",{...key,mode:"cancel"})).status,"cancelled");
 assert.equal((await call("start_queue",start)).error,"DRAFT_MISMATCH_OR_EXPIRED");
 const immediate=await call("prepare_bulk_delete",{...bulk,delaySeconds:0});
 await call("start_queue",{draftId:immediate.draftId,approvedBatch:immediate.action,confirm:true});
 let progress;
 for(let i=0;i<40;i++){
  progress=await call("queue_status");
  if(progress.status==="stopped")break;
  await wait(50);
 }
 assert.equal(progress.reason,"DELETE_TARGET_CHANGED");
 assert.equal(JSON.parse(readFileSync(state,"utf8")).journal.length,0);
 const action={kind:"edit",messageRef:"1|1001",text:"replacement"};
 const edit=await call("prepare_message_change",{action});
 const request={draftId:edit.draftId,approvedAction:action,confirm:true};
 assert.equal((await call("execute_message_change",{...request,approvedAction:{...action,text:"tampered"}})).error,"DRAFT_MISMATCH_OR_EXPIRED");
 const stale=await call("prepare_message_change",{action:{...action,text:"other"}});
 assert.equal((await call("execute_message_change",request)).status,"edit_verified");
 assert.equal((await call("execute_message_change",{draftId:stale.draftId,approvedAction:stale.action,confirm:true})).error,"MESSAGE_CHANGED");
 const range=await call("prepare_delete_range",{afterRef:"8|1000"});
 assert.equal(range.action.count,1);
 const approval={draftId:range.draftId,...range.action,confirm:true};
 assert.equal((await call("delete_range_preview",{draftId:range.draftId})).messages[0].messageRef,"1|1001");
 for(const edit of [{count:2},{throughRef:"2|1002"},{afterRef:"9|1000"},{intervalSeconds:10},{selectionId:"a".repeat(64)}]){
  assert.equal((await call("start_delete_range",{...approval,...edit})).error,"DRAFT_MISMATCH_OR_EXPIRED");
 }
 const started=await call("start_delete_range",approval);
 assert.equal(started.rangeDelete,true);
 assert.equal((await call("cancel_queue",{queueId:started.queueId})).status,"cancelled");
 assert.equal((await call("start_delete_range",approval)).error,"DRAFT_MISMATCH_OR_EXPIRED");
 const discarded=await call("prepare_bulk_delete",bulk);
 assert.equal((await call("discard_draft",{draftId:discarded.draftId})).discarded,true);
 assert.equal(JSON.parse(readFileSync(state,"utf8")).journal.length,1);
});
