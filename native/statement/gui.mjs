import {createServer} from "node:http";
import {randomBytes,timingSafeEqual} from "node:crypto";
import {readFileSync} from "node:fs";
import {localClient,needsReview} from "./client.mjs";
const PORT=18083;
const page=readFileSync(new URL("./dashboard.html",import.meta.url),"utf8");
const equal=(a,b)=>typeof a==="string"&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
async function body(req){const chunks=[];let n=0;for await(const c of req){n+=c.length;if(n>65536)throw Error("BODY_LIMIT");chunks.push(c);}return JSON.parse(Buffer.concat(chunks).toString("utf8"));}
export async function gui(){
 const session=await localClient(),token=randomBytes(32).toString("hex");
 const tools=session.tools.filter(t=>t.name!=="bale_reply_event");
 let busy=false,pending=null;
 const server=createServer({requestTimeout:15000,headersTimeout:10000},async(req,res)=>{
  res.setHeader("Cache-Control","no-store");res.setHeader("X-Content-Type-Options","nosniff");res.setHeader("Referrer-Policy","no-referrer");res.setHeader("X-Frame-Options","DENY");res.setHeader("Content-Security-Policy","default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  const reply=(status,data)=>{res.writeHead(status,{"Content-Type":"application/json; charset=utf-8"});res.end(JSON.stringify(data));};
  if(req.headers.host!=="127.0.0.1:"+PORT||req.headers.origin&&req.headers.origin!=="http://127.0.0.1:"+PORT){reply(403,{error:"ORIGIN_DENIED"});return;}
  if(req.method==="GET"&&req.url==="/"){res.writeHead(200,{"Content-Type":"text/html; charset=utf-8"});res.end(page);return;}
  if(!equal(req.headers.authorization,"Bearer "+token)){reply(401,{error:"UNAUTHORIZED"});return;}
  if(req.method==="GET"&&req.url==="/tools"){reply(200,tools.map(t=>({...t,review:needsReview(t.name)})));return;}
  if(req.method!=="POST"||!["/preview","/execute"].includes(req.url)||req.headers.origin!=="http://127.0.0.1:"+PORT||!/^application\/json(?:;|$)/i.test(req.headers["content-type"]??"")){reply(403,{error:"REQUEST_DENIED"});return;}
  if(busy){reply(409,{error:"ONE_CALL_AT_A_TIME"});return;}
  busy=true;
  try{
   const data=await body(req);
   if(req.url==="/preview"){
    const tool=tools.find(t=>t.name===data.name);
    if(!tool||!data.args||typeof data.args!=="object"||Array.isArray(data.args))throw Error("INVALID_TOOL_OR_ARGUMENTS");
    pending={id:randomBytes(24).toString("hex"),name:tool.name,args:data.args,review:needsReview(tool.name),expires:Date.now()+120000};
    reply(200,{id:pending.id,name:pending.name,args:pending.args,review:pending.review});
   }else{
    if(!pending||pending.expires<Date.now()||data.id!==pending.id||(pending.review&&data.confirm!=="EXECUTE"))throw Error("REVIEW_EXPIRED_OR_CONFIRMATION_REQUIRED");
    const approved=pending;pending=null;
    const result=await session.call(approved.name,approved.args);reply(200,result);
   }
  }catch{reply(400,{error:"CALL_FAILED_OR_OUTCOME_UNKNOWN",note:"No automatic retry. Check native status or the Bale app before another write."});}finally{busy=false;}
 });
 try{await new Promise((resolve,reject)=>{server.once("error",reject);server.listen(PORT,"127.0.0.1",resolve);});}
 catch(e){await session.close().catch(()=>{});throw e;}
 process.stdout.write("Statement dashboard (private; do not share URL):\nhttp://127.0.0.1:"+PORT+"/#"+token+"\nFor SSH, forward local port 18083 to remote 127.0.0.1:18083. Ctrl+C stops the dashboard.\n");
 await new Promise(resolve=>{const stop=()=>{server.close(resolve);server.closeAllConnections();};process.once("SIGINT",stop);process.once("SIGTERM",stop);});
 await session.close().catch(()=>{});
}
