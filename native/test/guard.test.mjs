import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,readFileSync,readdirSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {parseCommand,emptyState} from "../guard/commands.mjs";
import {connect,handle,botAPI,configuration} from "../guard/service.mjs";
import {openStorage} from "../guard/storage.mjs";

const groupId=-100,botId=90,chat={type:"group",id:groupId};
const user=id=>({id,is_bot:id===botId});
const message=(from,text,extra={})=>({message_id:123,chat,date:110,from:user(from),text,...extra});
const reply={reply_to_message:message(20,"member text",{message_id:50})};
const admin=id=>({user:user(id),status:"administrator",can_delete_messages:true,can_restrict_members:true});

function fixture(){
 const state=emptyState(),writes=[],saved=[];
 const roles=new Map([[10,admin(10)],[botId,admin(botId)],[30,admin(30)]]);
 const context={groupId,botId,started:100,admins:new Set([10]),member:async id=>roles.get(id)??{user:user(id),status:"member"}};
 const save=next=>saved.push(structuredClone(next));
 const api=async(method,args)=>{writes.push({method,args});return true;};
 let seq=0;
 const send=(msg,now=msg.date)=>handle(context,state,{update_id:seq++,message:msg},now,save,api);
 return {context,state,send,roles,writes,saved,api,save};
}

test("exact Persian grammar supports different digit scripts, هزار and reversals",()=>{
 for(const text of ["سکوت هزار","سكوت ١٠٠٠","سکوت 1000","سکوت ۱۰۰۰"])
  assert.deepEqual(parseCommand(text),{kind:"mute",minutes:1000});
 for(const text of ["سکوت -1","سکوت ۰","سکوت 43201","بن کن","«بن»","قفل گروه؟","بن\n","لطفاً قفل گروه","سکوت 3.5"])
  assert.equal(parseCommand(text),null);
 assert.equal(parseCommand("باز کردن گروه").kind,"unlock");
 assert.equal(parseCommand("رفع سکوت").kind,"unmute");
});
test("only current allowlisted human administrators can issue direct fresh commands",async()=>{
 const f=fixture();
 for(const extra of [{forward_date:10},{forward_from:user(10)},{sender_chat:chat},{via_bot:user(90)},
  {edit_date:100},{entities:[{type:"code"}]},{chat:{id:groupId,type:"private"}},{chat:{...chat,id:-300}},
  {from:user(30)},{from:user(botId)},{date:99},{date:120}]){
  await f.send(message(10,"قفل گروه",extra),110);
 }
 await f.send(message(10,"قفل گروه"),171);
 await handle(f.context,f.state,{update_id:100,edited_message:message(10,"قفل گروه")},110,f.save,f.api);
 assert.equal(f.writes.length,0);
 await handle(f.context,f.state,{update_id:101,message:message(10,"قفل گروه")},110,f.save,f.api);
 assert.equal(f.state.lockedAt,110);
 f.roles.delete(10);
 await handle(f.context,f.state,{update_id:102,message:message(10,"باز گروه")},110,f.save,f.api);
 assert.equal(f.state.lockedAt,110);
});
test("lock deletes new ordinary member posts including media, leaving admins alone",async()=>{
 const f=fixture();
 await f.send(message(10,"قفل گروه"));
 await f.send(message(20,undefined,{photo:[{}]}));
 await f.send(message(30,"other admin"));
 await f.send(message(20,"older",{date:109}),111);
 await f.send(message(10,"باز گروه"));
 await f.send(message(20,"after unlock"));
 assert.deepEqual(f.writes.map(w=>w.method),["sendMessage","deleteMessage","sendMessage"]);
 assert.deepEqual(f.writes[1].args,{chat_id:groupId,message_id:123});
});
test("timed mute covers only the target for exactly 1000 minutes and can be lifted early",async()=>{
 const f=fixture();
 await f.send(message(10,"سکوت هزار",reply));
 assert.equal(f.state.mutes[20].until,60110);
 await f.send(message(21,"free"));
 await f.send(message(20,"muted",{date:60109}));
 await f.send(message(20,"expired",{date:60110}));
 assert.equal(f.state.mutes[20],undefined);
 await f.send(message(10,"سکوت ۱۰۰۰",{...reply,date:60111}));
 await f.send(message(10,"رفع سکوت",{...reply,date:60112}));
 await f.send(message(20,"free",{date:60113}));
 assert.equal(f.writes.filter(w=>w.method==="deleteMessage").length,1);
 assert.equal(f.state.mutes[20],undefined);
});
test("ban uses exact replied-to user in the configured group, once per update",async()=>{
 const f=fixture(),update={update_id:1,message:message(10,"بن",reply)};
 const api=async(method,args)=>{
  assert.equal(f.saved[0].offset,2);
  return f.api(method,args);
 };
 for(let i=0;i<2;i++)await handle(f.context,f.state,update,110,f.save,api);
 assert.deepEqual(f.writes[0],{method:"banChatMember",args:{chat_id:groupId,user_id:20}});
 assert.equal(f.writes.length,2);
});
test("refuse missing, cross-group, forwarded, bot, self and admin targets",async()=>{
 const f=fixture();
 for(const target of [undefined,message(20,"bad",{chat:{...chat,id:2}}),message(20,"bad",{forward_date:20}),message(botId,"bot"),message(10,"self"),message(30,"admin")]){
  for(const cmd of ["بن","سکوت ۱۰۰۰"])await f.send(message(10,cmd,{reply_to_message:target}));
 }
 assert.deepEqual(f.state.mutes,{});
 assert.ok(f.writes.every(w=>w.method==="sendMessage"));
});
test("check the operator and bot rights before writes and skip newly promoted targets",async()=>{
 const f=fixture();
 f.roles.get(10).can_restrict_members=false;
 await f.send(message(10,"بن",reply));
 f.roles.get(10).can_restrict_members=true;
 f.roles.get(botId).can_restrict_members=false;
 await f.send(message(10,"بن",reply));
 await f.send(message(10,"قفل گروه"));
 f.roles.set(20,admin(20));
 await f.send(message(20,"now admin"));
 f.roles.get(botId).can_delete_messages=false;
 await f.send(message(21,"no permissions"));
 assert.ok(f.writes.every(w=>w.method==="sendMessage"));
});
test("failed persistence blocks sending and uncertain ban is never repeated",async()=>{
 const f=fixture(),update={update_id:5,message:message(10,"بن",reply)};
 await assert.rejects(handle(f.context,f.state,update,110,()=>{throw Error("disk");},f.api));
 assert.equal(f.state.offset,0);assert.equal(f.writes.length,0);
 let count=0;
 const fail=async()=>{count++;throw Error("timeout");};
 await assert.rejects(handle(f.context,f.state,update,110,f.save,fail));
 await handle(f.context,f.state,update,110,f.save,fail);
 assert.equal(count,1);
});
test("storage isolates bot/group and survives restart without storing text",t=>{
 const dir=mkdtempSync(join(tmpdir(),"bale-guard-"));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const a=openStorage(dir,botId,groupId);
 assert.throws(()=>openStorage(dir,botId,-444));
 const next={offset:44,lockedAt:110,mutes:{"20":{from:120,until:610}}};
 a.save(next);a.close();
 const b=openStorage(dir,botId,groupId);
 assert.deepEqual(b.state,next);b.close();
 assert.equal(readdirSync(dir).length,1);
 assert.deepEqual(JSON.parse(readFileSync(join(dir,readdirSync(dir)[0]),"utf8")),next);
 const c=openStorage(dir,botId,-444);
 assert.deepEqual(c.state,emptyState());c.close();
});
test("startup validates bot rights, configured group type and IDs",async()=>{
 const env={BALE_GUARD_GROUP:"-100",BALE_GUARD_ADMINS:"10, 30",BALE_GUARD_TOKEN:"test:fake"};
 const config=configuration(env);
 assert.throws(()=>configuration({...env,BALE_GUARD_ADMINS:"*"}));
 assert.throws(()=>configuration({...env,BALE_GUARD_GROUP:"1e2"}));
 const responses={getMe:user(botId),getChat:chat,getChatMember:admin(botId)};
 const api=async method=>responses[method];
 assert.equal((await connect(config,api)).botId,botId);
 responses.getChat={id:groupId,type:"channel"};
 await assert.rejects(connect(config,api),/GROUP_UNVERIFIED/);
 responses.getChat=chat;responses.getChatMember.can_delete_messages=false;
 await assert.rejects(connect(config,api),/RIGHTS_REQUIRED/);
});
test("bot API uses official host and surfaces retry interval without private response data",async()=>{
 const api=botAPI("fake",async(url,options)=>{
  assert.equal(url,"https://tapi.bale.ai/botfake/getUpdates");
  assert.equal(options.redirect,"error");
  return {ok:false,json:async()=>({ok:false,description:"private",parameters:{retry_after:17}})};
 });
 await assert.rejects(api("getUpdates"),err=>err.retryAfter===17&&!err.message.includes("private"));
});

test("guard worker polls, locks, deletes, unlocks and bans via simulated Bot API",async t=>{
 const {spawnSync}=await import("node:child_process");
 const {fileURLToPath,pathToFileURL}=await import("node:url");
 const {writeFileSync}=await import("node:fs");
 const home=mkdtempSync(join(tmpdir(),"bale-worker-"));
 t.after(()=>rmSync(home,{recursive:true,force:true}));
 const preload=join(home,"mock.mjs");
 const batch=[
  message(10,"قفل گروه"),message(20,"ordinary post"),message(10,"باز گروه"),
  message(20,"allowed"),message(10,"بن",reply)
 ].map((m,i)=>({update_id:i,message:{...m,message_id:i+1}}));
 writeFileSync(preload,`
  import {appendFileSync} from "node:fs";
  const record=call=>appendFileSync(new URL("./calls.jsonl",import.meta.url),JSON.stringify(call)+"\\n");
  let clock=109000;
  Date.now=()=>clock;
  globalThis.fetch=async(url,{body})=>{
   const args=JSON.parse(body),method=url.split("/").at(-1);
   const answer=result=>({ok:true,json:async()=>({ok:true,result})});
   if(method==="getMe")return answer(${JSON.stringify(user(botId))});
   if(method==="getChat")return answer(${JSON.stringify(chat)});
   if(method==="getChatMember"){
    const id=args.user_id;
    return answer({user:{id},status:id===20?"member":"administrator",can_delete_messages:true,can_restrict_members:true});
   }
   if(method==="getUpdates"){
    if(args.offset===5)process.exit(0);
    if(args.offset!==0)process.exit(2);
    clock=110000;
    return answer(${JSON.stringify(batch)});
   }
   record({method,args});
   return answer(true);
  };
 `);
 const child=spawnSync(process.execPath,["--import",pathToFileURL(preload).href,fileURLToPath(new URL("../guard/run.mjs",import.meta.url))],{
  env:{HOME:home,USERPROFILE:home,BALE_GUARD_TOKEN:"test:fake",BALE_GUARD_GROUP:"-100",BALE_GUARD_ADMINS:"10"},
  encoding:"utf8",timeout:5000
 });
 assert.equal(child.status,0,child.stderr);
 assert.doesNotMatch(child.stdout+child.stderr,/test:fake/);
 const calls=readFileSync(join(home,"calls.jsonl"),"utf8").trim().split("\n").map(line=>JSON.parse(line));
 assert.deepEqual(calls.map(c=>c.method),["sendMessage","deleteMessage","sendMessage","banChatMember","sendMessage"]);
 assert.equal(calls[1].args.message_id,2);
 assert.equal(calls[3].args.user_id,20);
 assert.ok(calls.every(c=>c.args.chat_id===groupId));
});

test("guard mentions an unnamed sender with a reply and UID link, including the topic",async()=>{
 const f=fixture();
 await f.send(message(10,"منشن",{...reply,message_thread_id:7}));
 assert.deepEqual(f.writes,[{method:"sendMessage",args:{
  chat_id:groupId,text:"[عضو گروه](bale://user?id=20)",reply_to_message_id:50,message_thread_id:7
 }}]);
});
test("numeric IDs use current membership and current username without trusting display names",async()=>{
 const f=fixture();
 f.roles.set(20,{status:"member",user:{...user(20),username:"current_user"}});
 await f.send(message(10,"منشن ۲۰"));
 assert.equal(f.writes[0].args.text,"@current_user");
 f.roles.set(20,{status:"left",user:user(20)});
 await f.send(message(10,"منشن 20"));
 assert.match(f.writes[1].args.text,/تأیید نشد/);
 assert.equal(parseCommand("منشن 9007199254740993"),null);
 assert.equal(parseCommand("منشن 0"),null);
});
test("local aliases survive restart, cannot be reassigned silently and are removable",async t=>{
 const dir=mkdtempSync(join(tmpdir(),"bale-names-"));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const f=fixture();
 await f.send(message(10,"ثبت نام علی",reply));
 await f.send(message(10,"ثبت نام علی",{reply_to_message:message(21,"other")}));
 assert.match(f.writes[1].args.text,/دیگری/);
 const first=openStorage(dir,botId,groupId);
 first.save(f.state);first.close();
 const second=openStorage(dir,botId,groupId);
 const restored=second.state;
 second.close();
 await handle(f.context,restored,{update_id:3,message:message(10,"منشن علي")},110,f.save,f.api);
 assert.equal(f.writes[2].args.text,"[علی](bale://user?id=20)");
 await f.send(message(10,"حذف نام علی"));
 await f.send(message(10,"منشن علی"));
 assert.match(f.writes.at(-1).args.text,/ثبت نشده/);
});
test("reject non-admin alias writes, ambiguous replies, forged identities and unsafe labels",async()=>{
 const f=fixture();
 await f.send(message(20,"ثبت نام علی",reply));
 await f.send(message(10,"ثبت نام علی",{reply_to_message:message(20,"foreign",{chat:{...chat,id:-88}})}));
 await f.send(message(10,"منشن 21",reply));
 f.roles.set(20,{user:user(22),status:"member"});
 await f.send(message(10,"منشن",reply));
 assert.equal(f.state.names,undefined);
 assert.ok(f.writes.every(w=>!w.args.reply_to_message_id&&!w.args.text.includes("bale://")));
 for(const raw of ["ثبت نام [لینک]","ثبت نام ۱۲۳","منشن __proto__","منشن @test"])assert.equal(parseCommand(raw),null);
});
