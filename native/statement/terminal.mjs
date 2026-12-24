import {createInterface} from "node:readline/promises";
import {stdin,stdout} from "node:process";
import {localClient,safeText,needsReview,displayResult} from "./client.mjs";
export async function terminal(){
 if(!stdin.isTTY||!stdout.isTTY)throw Error("INTERACTIVE_TERMINAL_REQUIRED");
 const rl=createInterface({input:stdin,output:stdout});
 const print=x=>stdout.write(safeText(x)+"\n");
 let session;
 try{
  session=await localClient();
  const tools=session.tools.filter(t=>t.name!=="bale_reply_event");
  const list=()=>tools.forEach((t,i)=>print(String(i+1).padStart(2)+"  "+(needsReview(t.name)?"[review] ":"[read]   ")+t.name));
  print("\n╔══════════════════════════════════╗\n║  BALE MCP  ·  V1 STATEMENT       ║\n║  Operator console                ║\n╚══════════════════════════════════╝");
  print("Choose a numbered tool; /tools lists commands; /exit closes. Native approvals, pacing and cooldowns remain enforced.");list();
  while(true){
   const line=(await rl.question("\nStatement > ")).trim();if(line==="/exit")break;if(line==="/tools"){list();continue;}if(!line)continue;
   const tool=tools[Number(line)-1]??tools.find(t=>t.name===line);
   if(!tool){print("Unknown tool.");continue;}
   print(tool.description+"\n"+JSON.stringify(tool.inputSchema,null,2));
   try{
    const args=JSON.parse((await rl.question("Arguments JSON (blank = {}): ")).trim()||"{}");
    if(needsReview(tool.name)){
     print("Exact requested action:\n"+JSON.stringify({tool:tool.name,args},null,2));
     if((await rl.question("Type EXECUTE to authorize this call, or Enter to cancel: "))!=="EXECUTE"){print("Canceled.");continue;}
    }
    print(JSON.stringify(displayResult(await session.call(tool.name,args)),null,2));
   }catch(e){print("Call failed or outcome unknown. Inspect native status before another write; no automatic retry.");}
  }
 }finally{rl.close();await session?.close().catch(()=>{});}
}
