import {spawnSync} from "node:child_process";
import {mkdirSync,existsSync,lstatSync,chmodSync} from "node:fs";
import {homedir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {createInterface} from "node:readline/promises";
import {stdin,stdout} from "node:process";
const native=fileURLToPath(new URL("../server.mjs",import.meta.url)),root=fileURLToPath(new URL("../",import.meta.url));
const dir=join(homedir(),".balemcp-native"),marker=join(dir,"statement-configured");
const mode=process.argv[2]??"menu";
function run(cmd,args,env=process.env){const p=spawnSync(cmd,args,{stdio:"inherit",cwd:root,env,shell:false});if(p.error)throw Error("COMMAND_UNAVAILABLE: "+cmd);return p.status??1;}
function setup(){return run(process.execPath,[native,"--statement-setup"]);}
function home(kind){const d=join(homedir(),".statement-codex-"+kind);mkdirSync(d,{recursive:true,mode:0o700});const st=lstatSync(d);if(!st.isDirectory()||st.isSymbolicLink()||(process.getuid&&st.uid!==process.getuid()))throw Error("UNSAFE_CODEX_HOME");if(process.platform!=="win32")chmodSync(d,0o700);return d;}
async function codex(kind){
 const env={...process.env,CODEX_HOME:home(kind)};
 delete env.OPENAI_API_KEY;delete env.CODEX_API_KEY;delete env.STATEMENT_API_KEY;
 const config=["-c","mcp_servers.bale_statement.command="+JSON.stringify(process.execPath),"-c","mcp_servers.bale_statement.args="+JSON.stringify([native,"--statement-readonly"]),"--sandbox","read-only","--ask-for-approval","on-request"];
 if(kind==="custom"){
  const url=new URL(process.env.STATEMENT_API_BASE??"");
  if(url.username||url.password||url.search||url.hash||!(url.protocol==="https:"||(url.protocol==="http:"&&["127.0.0.1","localhost","[::1]"].includes(url.hostname))))throw Error("USE_TRUSTED_HTTPS_OR_LOOPBACK_API_BASE");
  const model=process.env.STATEMENT_API_MODEL,key=process.env.STATEMENT_API_KEY;
  if(!model||!key||/[\r\n]/.test(key)||model.length>160)throw Error("SET_STATEMENT_API_MODEL_AND_KEY");
  env.STATEMENT_API_KEY=key;
  config.push("-c",'model_provider="statement_custom"',"-c","model="+JSON.stringify(model),"-c",'model_providers.statement_custom.name="Statement custom API"',"-c","model_providers.statement_custom.base_url="+JSON.stringify(url.toString().replace(/\/$/,"")),"-c",'model_providers.statement_custom.env_key="STATEMENT_API_KEY"',"-c",'model_providers.statement_custom.wire_api="responses"');
 }else{
  if(run("codex",["login","status"],env)!==0&&run("codex",["login","--device-auth"],env)!==0)return 1;
 }
 if(!stdin.isTTY||!stdout.isTTY)throw Error("INTERACTIVE_TERMINAL_REQUIRED");
 const rl=createInterface({input:stdin,output:stdout});
 try{
  stdout.write("\nThe selected AI provider may receive approved Bale group/channel content. Do not share participant data without permission. Codex has a read-only Bale tool catalog; use the operator console for writes.\n");
  if((await rl.question("Type SHARE to permit this session, or Enter to cancel: "))!=="SHARE")return 1;
 }finally{rl.close();}
 return run("codex",config,env);
}
async function main(){
 if(mode==="login"){const env={...process.env,CODEX_HOME:home("chatgpt")};delete env.OPENAI_API_KEY;delete env.CODEX_API_KEY;delete env.STATEMENT_API_KEY;return run("codex",["login","--device-auth"],env);}
 if(mode==="setup")return setup();
 if(!["menu","console","gui","codex","custom"].includes(mode))throw Error("UNKNOWN_STATEMENT_MODE");
 if(!existsSync(marker)){const result=setup();if(result!==0)return result;}
 let chosen=mode;
 if(mode==="menu"){
  const rl=createInterface({input:stdin,output:stdout});
  try{stdout.write("\n BALEMCP / V1 STATEMENT\n ───────────────────────────\n 1  Terminal operator console\n 2  Local browser dashboard\n 3  Official Codex (ChatGPT login)\n 4  Codex (custom Responses API)\n 5  Permission setup\n 0  Exit\n");chosen=({"1":"console","2":"gui","3":"codex","4":"custom","5":"setup","0":"exit"})[(await rl.question("Select: ")).trim()]??"exit";}finally{rl.close();}
 }
 if(chosen==="setup")return setup();
 if(chosen==="exit")return 0;
 if(chosen==="codex"||chosen==="custom")return codex(chosen==="custom"?"custom":"chatgpt");
 if(chosen==="console"){await (await import("./terminal.mjs")).terminal();return 0;}
 await (await import("./gui.mjs")).gui();return 0;
}
main().then(code=>{process.exitCode=code;}).catch(e=>{process.stderr.write("Statement: "+(e?.message??"FAILED")+"\n");process.exitCode=1;});
