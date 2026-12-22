import {homedir} from "node:os";
import {join} from "node:path";
import {setTimeout as wait} from "node:timers/promises";
import {configuration,botAPI,connect,handle} from "./service.mjs";
import {openStorage} from "./storage.mjs";
import {emptyState,help} from "./commands.mjs";

const now=()=>Math.floor(Date.now()/1000);
async function run(){
 const option=process.argv[2];
 if(option==="--help"){console.log(help);return;}
 if(process.argv.length>3||![undefined,"--check","--clear-rules"].includes(option))throw Error("USAGE");
 const config=configuration(process.env);
 const api=botAPI(config.token);
 delete process.env.BALE_GUARD_TOKEN;
 const context=await connect(config,api);
 if(option==="--check"){
  console.log("Bale Guard permissions verified. No updates consumed or messages sent.");
  return;
 }
 const store=openStorage(join(homedir(),".balemcp-guard"),context.botId,context.groupId);
 process.once("exit",store.close);
 if(option==="--clear-rules"){
  store.save({...store.state,...emptyState(),offset:store.state.offset});
  console.log("Local locks and mutes cleared. Bale bans are unchanged.");
  return;
 }
 // Skip the startup second too, since the wire clock has second precision.
 context.started=now()+1;
 console.log("Bale Guard active. Lock and mute delete new messages after delivery.");
 for(;;){
  let updates;
  try{
   updates=await api("getUpdates",{offset:store.state.offset,limit:100,timeout:25});
   if(!Array.isArray(updates))throw Error("BAD_BATCH");
  }catch(e){
   console.error("Guard polling unavailable. Check network and webhook configuration.");
   await wait((e.retryAfter??5)*1000);
   continue;
  }
  for(const update of updates){
   try{
    await handle(context,store.state,update,now(),store.save,api);
   }catch(e){
    if(e?.code||e?.message==="BAD_UPDATE"||e?.message==="INVALID_GUARD_STATE")throw e;
    console.error("Guard update failed. Inspect Bale before repeating a command.");
    await wait((e.retryAfter??5)*1000);
    break;
   }
  }
 }
}
process.once("SIGINT",()=>process.exit(0));
process.once("SIGTERM",()=>process.exit(0));
run().catch(e=>{
 // Do not log request URLs, tokens, message bodies or API response text.
 console.error(e?.code==="EEXIST"?"Guard already running or stale lock. See GUARD.fa.md.":
  "Guard stopped. Check local configuration, state and bot rights. See GUARD.fa.md.");
 process.exitCode=1;
});
