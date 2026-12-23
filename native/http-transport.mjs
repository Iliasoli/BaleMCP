import {createServer} from "node:http";
import {timingSafeEqual} from "node:crypto";
import {StreamableHTTPServerTransport} from "@modelcontextprotocol/sdk/server/streamableHttp.js";
const LIMIT=64*1024;
export const validToken=t=>typeof t==="string"&&/^[a-f0-9]{64}$/.test(t);
export function authorized(header,token){
 if(!validToken(token)||typeof header!=="string"||!/^Bearer [a-f0-9]{64}$/.test(header))return false;
 return timingSafeEqual(Buffer.from(header.slice(7),"hex"),Buffer.from(token,"hex"));
}
export function checkRequest({headers,method,url},token,port){
 const host=headers.host;
 if(host!=="127.0.0.1:"+port&&host!=="localhost:"+port)return 403;
 if(headers.origin!==undefined)return 403;
 if(url!=="/mcp")return 404;
 if(!authorized(headers.authorization,token))return 401;
 if(method!=="POST")return 405;
 if(!/^application\/json(?:\s*;|$)/i.test(headers["content-type"]??""))return 415;
 const len=headers["content-length"];
 if(len!==undefined&&(!/^\d+$/.test(len)||Number(len)>LIMIT))return 413;
 if(headers["mcp-session-id"]!==undefined)return 400;
 return 0;
}
function reject(res,status){
 if(res.destroyed||res.headersSent)return;
 res.writeHead(status,{"Content-Type":"application/json","Cache-Control":"no-store",...(status===401?{"WWW-Authenticate":'Bearer realm="BaleMCP"'}:{}),...(status===405?{Allow:"POST"}:{})});
 res.end(JSON.stringify({jsonrpc:"2.0",error:{code:-32000,message:"Request rejected"},id:null}));
}
export async function startHttp({token,makeServer,eventRequest,port=18082,cloudBinding=undefined}){
 if(!validToken(token)||!Number.isInteger(port)||port<1024||port>65535)throw Error("INVALID_HTTP_CONFIG");
 if(cloudBinding!==undefined&&(typeof cloudBinding!=="string"||! /^[1-9][0-9]{0,9}$/.test(cloudBinding)))throw Error("INVALID_CLOUD_BINDING");
 let active=0,stopping=false;
 const listener=createServer({maxHeaderSize:8192,requestTimeout:15000,headersTimeout:10000,keepAliveTimeout:5000},async(req,res)=>{
  res.setHeader("Cache-Control","no-store");
  const denied=checkRequest(req,token,port);
  if(denied){reject(res,denied);req.resume();return;}
  if(stopping||active>=4){reject(res,503);req.resume();return;}
  if(cloudBinding!==undefined)res.setHeader("X-BaleMCP-Cloud-Binding",cloudBinding);
  active++;let server,transport,cleaned=false;
  const cleanup=async()=>{if(cleaned)return;cleaned=true;try{await server?.close();}catch{}try{await transport?.close();}catch{}active--;};
  try{
   const chunks=[];let size=0;
   for await(const chunk of req){size+=chunk.length;if(size>LIMIT){reject(res,413);return;}chunks.push(chunk);}
   let body;try{body=JSON.parse(Buffer.concat(chunks).toString("utf8"));}catch{reject(res,400);return;}
   if(!body||typeof body!=="object"||Array.isArray(body)){reject(res,400);return;}
   if(res.destroyed||stopping)return;
   if(eventRequest&&typeof body.method==="string"&&body.method.startsWith("events/")){
    if(body.jsonrpc!=="2.0"||!Object.hasOwn(body,"id")||!(typeof body.id==="string"||typeof body.id==="number")){reject(res,400);return;}
    const reply=await eventRequest(body);
    if(!res.destroyed&&!res.headersSent){res.writeHead(200,{"Content-Type":"application/json"});res.end(JSON.stringify({jsonrpc:"2.0",id:body.id,...reply}));}
    return;
   }
   server=makeServer();
   // SDK v1 stateless transports are single-request instances.
   transport=new StreamableHTTPServerTransport({sessionIdGenerator:undefined,enableJsonResponse:true});
   await server.connect(transport);
   await transport.handleRequest(req,res,body);
  }catch{reject(res,500);}
  finally{await cleanup();}
 });
 listener.maxConnections=16;
 await new Promise((resolve,reject)=>{listener.once("error",reject);listener.listen(port,"127.0.0.1",()=>{listener.off("error",reject);resolve();});});
 return {port,async close(){stopping=true;await new Promise(resolve=>{listener.close(resolve);listener.closeAllConnections();});}};
}
