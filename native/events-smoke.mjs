import {readFileSync} from "node:fs";
import {homedir} from "node:os";
import {join} from "node:path";
const token=readFileSync(join(homedir(),".balemcp-native","http-token"),"utf8").trim();
const endpoint="http://127.0.0.1:18082/mcp";
let id=0;
async function rpc(method,params={}){
 const response=await fetch(endpoint,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json",Accept:"application/json, text/event-stream"},body:JSON.stringify({jsonrpc:"2.0",id:++id,method,params})});
 if(!response.ok)throw Error("HTTP "+response.status);
 return response.json();
}
const init=await rpc("initialize",{protocolVersion:"2025-03-26",capabilities:{},clientInfo:{name:"events-smoke",version:"1"}});
if(!init.result?.capabilities?.events)throw Error("Missing events capability");
const list=await rpc("events/list");
if(list.result?.events?.[0]?.name!=="bale.message.created")throw Error("Missing event definition (enable local monitor first)");
console.log("PASS: authenticated event discovery + bale.message.created");
const aliases=list.result.events[0].inputSchema?.properties?.alias?.enum;
if(!Array.isArray(aliases)||!aliases.length||!aliases.every(x=>typeof x==="string"))throw Error("Missing event alias enumeration");
const expected=process.argv.slice(2);
if(expected.some(a=>!aliases.includes(a)))throw Error("Missing expected event alias: "+expected.filter(a=>!aliases.includes(a)).join(", "));
console.log("PASS: event aliases: "+aliases.join(", "));
const trigger=list.result.events[0].payloadSchema?.properties?.replyTrigger?.enum;
if(JSON.stringify(trigger)!==JSON.stringify(["name","reply_to_account","none"]))throw Error("Missing addressed-only reply trigger schema");
console.log("PASS: addressed-only group reply trigger schema");
console.log(JSON.stringify(list.result));
const denied=await rpc("events/subscribe",{name:"bale.message.created",arguments:{alias:"not-approved"},delivery:{mode:"webhook",url:"https://invalid.example",secret:"invalid"}});
if(!denied.error)throw Error("Expected invalid subscription rejection");
console.log("PASS: unauthorized subscription denied; no callback sent");
