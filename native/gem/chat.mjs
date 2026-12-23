import {Client} from "@modelcontextprotocol/sdk/client/index.js";
import {StdioClientTransport} from "@modelcontextprotocol/sdk/client/stdio.js";
import {createInterface} from "node:readline/promises";
import {stdin,stdout} from "node:process";
import {fileURLToPath} from "node:url";
import {DEFAULT_MODEL,modelId,gemRequest,generate,chatTurn,parseMcp,display,appendHistory} from "./core.mjs";

const key=process.env.GEMINI_API_KEY?.trim(),model=modelId(process.env.GEMINI_MODEL||DEFAULT_MODEL);
const print=x=>stdout.write(display(x)+"\n");
const errorText=e=>/^[A-Z0-9_]{1,120}$/.test(e?.message??"")?e.message:"GEM_SESSION_OR_TRANSPORT_ERROR";
const help=()=>print("V1 Gem | /help /status /aliases /clear /send ALIAS TEXT /reply ALIAS REF TEXT /exit\nOther input: natural-language chat. Reads require explicit disclosure approval. Writes require exact local approval; no automatic replies.");
async function main(){
 if(!key)throw Error("GEMINI_API_KEY_REQUIRED");
 if(process.argv[2]==="--models"){
  let pageToken;for(let page=0;page<10;page++){
   const data=await gemRequest("/models?pageSize=100"+(pageToken?"&pageToken="+encodeURIComponent(pageToken):""),{key});
   for(const m of data.models??[])if(m.name?.startsWith("models/gemini-")&&m.supportedGenerationMethods?.includes("generateContent"))print(m.name.slice(7));
   pageToken=data.nextPageToken;if(!pageToken)break;
  }
  print("Catalog presence does not guarantee free access. Check AI Studio billing and quotas.");return;
 }
 if(process.argv.length!==2)throw Error("GEM_INVALID_COMMAND");
 if(!stdin.isTTY||!stdout.isTTY)throw Error("GEM_INTERACTIVE_TERMINAL_REQUIRED");
 const rl=createInterface({input:stdin,output:stdout,terminal:true});
 const client=new Client({name:"BaleMCP-V1-Gem",version:"1.0.0"});
 const transport=new StdioClientTransport({command:process.execPath,args:[fileURLToPath(new URL("../server.mjs",import.meta.url)),"--gem-stdio"],cwd:fileURLToPath(new URL("../",import.meta.url)),stderr:"inherit"});
 const ask=async q=>(await rl.question(q)).trim();
 let connected=false,history=[];
 const call=async(name,args={})=>parseMcp(await client.callTool({name,arguments:args},undefined,{timeout:60000}));
 try{
  print("Gemini receives your prompts and any approved tool output. Free-tier data may be used to improve Google's products. Do not send sensitive or non-consenting participants' data. Use an eligible account and region, with billing disabled if you want free-only use. The API key remains in this client.");
  if(await ask("Type ACCEPT to continue: ")!=="ACCEPT")return;
  await client.connect(transport);connected=true;
  const status=await call("bale_status");
  print(JSON.stringify(status,null,2));help();
  while(true){
   let input;try{input=await ask("Gem > ");}catch{break;}
   if(!input)continue;
   if(input==="/exit")break;
   try{
    if(input==="/help"){help();continue;}
    if(input==="/clear"){history=[];print("Local conversation cleared.");continue;}
    if(input==="/status"||input==="/aliases"){print(JSON.stringify(await call(input==="/status"?"bale_status":"bale_approved_chats"),null,2));continue;}
    const write=input.match(/^\/(send|reply)\s+([a-z][a-z0-9_-]{0,31})\s+([\s\S]+)$/);
    if(write){
     const [,kind,alias,rest]=write;let text=rest,action=null;
     if(kind==="reply"){
      const match=rest.match(/^(-?[0-9]{1,19}\|[0-9]{1,16})\s+([\s\S]+)$/);
      if(!match)throw Error("GEM_REPLY_REQUIRES_EXACT_REF");
      text=match[2];action={kind:"reply",messageRef:match[1],text};
     }
     if(!text.trim()||text.length>1000||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(text))throw Error("GEM_INVALID_TEXT");
     // Only direct terminal commands reach the write path. No model output is executed.
     const draft=await call(action?"bale_prepare_action":"bale_prepare_send",{alias,...(action?{action}:{text})});
     print(JSON.stringify(draft,null,2));
     if(await ask("Review the exact target and text. Type SEND to approve once: ")!=="SEND"){print("Canceled; no message sent.");continue;}
     const result=await call(action?"bale_execute_action":"bale_send_approved",{alias,draftId:draft.draftId,confirm:true,...(action?{approvedAction:draft.action}:{approvedText:draft.text})});
     print(JSON.stringify(result,null,2));continue;
    }
    if(input.startsWith("/")){print("Unknown command. /help");continue;}
    const result=await chatTurn({prompt:input,history:history.flat(),generateModel:contents=>generate({key,model,contents}),callRead:call,approveRead:async(name,args)=>{
     print("Gemini requests "+name+" "+JSON.stringify(args));
     return await ask("Allow this local read and transmit its result to Google? Type READ: ")==="READ";
    }});
    history=appendHistory(history,result.turn);print(result.text);
   }catch(e){print(errorText(e)+" — stopped this turn; no automatic retry. For uncertain writes, inspect Bale manually.");}
  }
 }finally{rl.close();if(connected)await client.close().catch(()=>{});else await transport.close().catch(()=>{});}
}
main().catch(e=>{print(errorText(e));process.exitCode=1;});
