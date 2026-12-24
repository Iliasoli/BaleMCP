import {Client} from "@modelcontextprotocol/sdk/client/index.js";
import {StdioClientTransport} from "@modelcontextprotocol/sdk/client/stdio.js";
import {fileURLToPath} from "node:url";
import {statementReadAllowed} from "./policy.mjs";
const native=fileURLToPath(new URL("../server.mjs",import.meta.url));
export const safeText=v=>String(v).replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,"?");
export function needsReview(name){return !statementReadAllowed(name)&&!["bale_read_event_image","bale_recent_events","bale_delete_range_preview","bale_guard_help"].includes(name);}
export async function localClient(){
 const client=new Client({name:"BaleMCP-Statement-Operator",version:"1.0.0"});
 const transport=new StdioClientTransport({command:process.execPath,args:[native],cwd:fileURLToPath(new URL("../",import.meta.url)),stderr:"inherit"});
 try{await client.connect(transport);}catch(e){await transport.close().catch(()=>{});throw e;}
 const tools=(await client.listTools()).tools;
 return {tools,async call(name,args){
  if(!tools.some(t=>t.name===name)||name==="bale_reply_event")throw Error("TOOL_NOT_AVAILABLE_IN_MANUAL_CONSOLE");
  if(!args||typeof args!=="object"||Array.isArray(args))throw Error("INVALID_ARGUMENTS");
  return client.callTool({name,arguments:args},undefined,{timeout:60000});
 },close:()=>client.close()};
}
export function displayResult(result){
 return {...result,content:result.content?.map(c=>c.type==="image"?{type:"image",mimeType:c.mimeType,bytes:Math.floor((c.data?.length??0)*3/4),note:"Image omitted from terminal JSON"}:c)};
}
