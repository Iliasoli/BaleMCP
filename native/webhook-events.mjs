import {channelList} from "./channels.mjs";
import {createHmac,createHash,randomBytes,timingSafeEqual} from "node:crypto";
import {request} from "node:https";
import {checkServerIdentity} from "node:tls";
import {lookup} from "node:dns/promises";
import {isIP} from "node:net";
import {eventDefinition} from "./events.mjs";
const DAY=86400000, ROTATE=300000, MAX=8, QUEUE=100;
export class EventError extends Error{constructor(code,reason){super("Event request rejected");this.code=code;this.reason=reason;}}
const invalid=()=>new EventError(-32602,"invalid_params");
const callbackError=reason=>new EventError(-32015,reason);
const exact=(x,keys)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).every(k=>keys.includes(k));
export const validHost=x=>typeof x==="string"&&x.length<=253&&/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(x)&&!isIP(x);
export function callbackUrl(value,host){
 if(typeof value!=="string"||value.length>2048)throw invalid();
 let u;try{u=new URL(value);}catch{throw invalid();}
 if(u.protocol!=="https:"||u.username||u.password||u.hash||u.port||!validHost(u.hostname))throw callbackError("invalid_url");
 if(!host||u.hostname!==host)throw callbackError("callback_host_not_allowed");
 return u;
}
// Conservative IPv4-only policy: fail closed on local, private, reserved,
// benchmarking, carrier NAT, documentation, multicast and special ranges.
export function publicIPv4(address){
 if(isIP(address)!==4)return false;
 const [a,b,c]=address.split(".").map(Number);
 return !(a===0||a===10||a===127||a>=224||a===100&&b>=64&&b<=127||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&(b===168||b===0||b===88&&c===99)||a===198&&(b===18||b===19||b===51&&c===100)||a===203&&b===0&&c===113);
}
export function keyOf(secret){
 if(typeof secret!=="string"||!/^whsec_[A-Za-z0-9+/]+={0,2}$/.test(secret))throw invalid();
 const raw=secret.slice(6),key=Buffer.from(raw,"base64");
 if(key.length<24||key.length>64||key.toString("base64").replace(/=+$/,"")!==raw.replace(/=+$/,""))throw invalid();
 return key;
}
// A candidate is diagnostic only; it never grants permission or initiates DNS/network access.
export const approvedAliases=policy=>[policy.alias,...channelList(policy).filter(c=>c.events).map(c=>c.alias),...(policy.privateChats??[]).map(p=>p.alias)];
export function candidateCallbackHost(p,policy){
 try{
  if(!policy.eventMonitor||!exact(p,["name","arguments","delivery","cursor","ttlMs"])||p.name!==eventDefinition.name||!exact(p.arguments,["alias"])||!approvedAliases(policy).includes(p.arguments.alias)||!exact(p.delivery,["mode","url","secret"])||p.delivery.mode!=="webhook")return null;
  keyOf(p.delivery.secret);
  const u=new URL(p.delivery.url);
  return callbackUrl(p.delivery.url,u.hostname).hostname;
 }catch{return null;}
}
export function signedHeaders(sub,eventId,body,now=Date.now()){
 const ts=String(Math.floor(now/1000)),signed=eventId+"."+ts+"."+body;
 const secrets=[sub.secret];if(sub.previousSecret&&sub.previousUntil>now)secrets.push(sub.previousSecret);
 return {"Content-Type":"application/json","Content-Length":Buffer.byteLength(body),"webhook-id":eventId,"webhook-timestamp":ts,"webhook-signature":secrets.map(k=>"v1,"+createHmac("sha256",keyOf(k)).update(signed).digest("base64")).join(" "),"X-MCP-Subscription-Id":sub.id};
}
// Preserve hostname verification even though the TCP destination is a checked IP.
// Supplying checkServerIdentity: undefined overrides Node's default and throws.
export function pinnedRequestOptions(u,address,headers,signal){
 return {hostname:address,port:443,servername:u.hostname,rejectUnauthorized:true,checkServerIdentity,agent:false,family:4,method:"POST",path:u.pathname+u.search,headers:{...headers,Host:u.hostname},signal};
}
export async function postPinned(url,headers,body,host){
 const u=callbackUrl(url,host);
 const signal=AbortSignal.timeout(10000);
 let addresses;
 try{addresses=await Promise.race([lookup(u.hostname,{all:true,family:4}),new Promise((_,reject)=>{signal.addEventListener("abort",()=>reject(callbackError("timeout")),{once:true});})]);}
 catch{throw callbackError(signal.aborted?"timeout":"dns_failed");}
 if(!addresses.length||addresses.some(x=>!publicIPv4(x.address)))throw callbackError("address_not_public");
 // Connect to the checked numeric address, retain DNS name for TLS and Host.
 const address=addresses[0].address;
 return new Promise((resolve,reject)=>{
  let req;try{req=request(pinnedRequestOptions(u,address,headers,signal),res=>{
   const chunks=[];let size=0;
   res.on("data",chunk=>{size+=chunk.length;if(size>16384){res.destroy();reject(callbackError("response_too_large"));}else chunks.push(chunk);});
   res.on("error",()=>reject(callbackError("network_error")));
   res.on("end",()=>resolve({status:res.statusCode,body:Buffer.concat(chunks).toString("utf8")}));
  });
  }catch(e){reject(callbackError(e?.code==="ERR_INVALID_ARG_TYPE"?"invalid_https_options":"request_construction_failed"));return;}
  req.on("error",e=>{const code=e?.code;const safe=["ECONNREFUSED","ECONNRESET","ENETUNREACH","EHOSTUNREACH","ETIMEDOUT","CERT_HAS_EXPIRED","ERR_TLS_CERT_ALTNAME_INVALID","UNABLE_TO_VERIFY_LEAF_SIGNATURE","SELF_SIGNED_CERT_IN_CHAIN","DEPTH_ZERO_SELF_SIGNED_CERT"];reject(callbackError(signal.aborted?"timeout":safe.includes(code)?code.toLowerCase():"network_error"));});req.end(body);
 });
}
const success=r=>r.status>=200&&r.status<300;
const safeEqual=(a,b)=>typeof a==="string"&&typeof b==="string"&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
export class WebhookEvents{
 constructor({policy,principal,trace=null,subscriptions=[],persist=()=>{},now=Date.now,post=postPinned,random=()=>randomBytes(24).toString("hex")}){
  this.policy=policy;this.trace=trace;this.principal=principal;this.persist=persist;this.now=now;this.post=post;this.random=random;this.queue=[];this.delivered=0;this.failed=0;this.dropped=0;this.lastError=null;this.subscriptionAttempts=0;this.lastSubscription=null;
  this.subs=new Map();this.deliveredKeys=new Map();
  for(const x of subscriptions.slice(0,MAX)){try{if(x.principal!==principal||!approvedAliases(policy).includes(x.alias)||x.expires<=now()||!policy.eventCallbackHost)continue;callbackUrl(x.url,policy.eventCallbackHost);keyOf(x.secret);if(x.previousSecret)keyOf(x.previousSecret);if(!/^sub_[a-f0-9]{64}$/.test(x.id)||!Number.isFinite(x.expires)||!Number.isFinite(x.verifiedAt)||!Number.isFinite(x.createdAt))continue;this.subs.set(x.id,x);}catch{}}
 }
 save(){this.persist([...this.subs.values()]);}
 prune(){const now=this.now();let changed=false;for(const [k,v] of this.subs){if(v.expires<=now){this.subs.delete(k);changed=true;}else if(v.previousSecret&&v.previousUntil<=now){delete v.previousSecret;delete v.previousUntil;changed=true;}}if(changed)this.save();this.queue=this.queue.filter(q=>{const keep=this.subs.has(q.id)&&q.deadline>now;if(!keep)this.trace?.eventStage?.(q.event.eventId,"webhookOutcome","expired_or_unsubscribed");return keep;});for(const [k,v] of this.deliveredKeys)if(!this.subs.has(v.id)||v.at<now-300000)this.deliveredKeys.delete(k);}
 list(){return {events:this.policy.eventMonitor?[{...eventDefinition,inputSchema:{...eventDefinition.inputSchema,properties:{alias:{type:"string",enum:approvedAliases(this.policy)}}}}]:[]};}
 identity(p,subscribe){
  if(!exact(p,subscribe?["name","arguments","delivery","cursor","ttlMs"]:["name","arguments","delivery"])||p.name!==eventDefinition.name||!exact(p.arguments,["alias"])||!approvedAliases(this.policy).includes(p.arguments.alias)||!exact(p.delivery,subscribe?["mode","url","secret"]:["mode","url"])||p.delivery.mode!=="webhook")throw invalid();
  // On unsubscribe, allow only the same configured hostname.
  const url=callbackUrl(p.delivery.url,this.policy.eventCallbackHost).href;
  const id="sub_"+createHash("sha256").update(JSON.stringify([this.principal,p.name,p.arguments.alias,url])).digest("hex");
  return {id,url};
 }
 async subscribe(p){
  this.subscriptionAttempts++;this.lastSubscription={stage:"validate",outcome:"pending",httpStatus:null,reason:null,at:new Date(this.now()).toISOString()};
  try{const result=await this.subscribeInternal(p);this.lastSubscription={...this.lastSubscription,stage:"complete",outcome:"accepted"};return result;}
  catch(e){this.lastSubscription={...this.lastSubscription,outcome:"rejected",reason:e instanceof EventError?e.reason:"internal_error"};throw e;}
 }
 async subscribeInternal(p){
  if(!this.policy.eventMonitor||!this.policy.eventCallbackHost)throw callbackError("local_opt_in_required");
  this.prune();const {id,url}=this.identity(p,true);keyOf(p.delivery.secret);
  if(p.cursor!==undefined&&p.cursor!==null)throw invalid();
  if(p.ttlMs!==undefined&&p.ttlMs!==null&&(!Number.isSafeInteger(p.ttlMs)||p.ttlMs<=0))throw invalid();
  const old=this.subs.get(id);if(!old&&this.subs.size>=MAX)throw new EventError(-32000,"subscription_limit");
  const now=this.now(),secret=p.delivery.secret;
  const sub={id,url,secret,alias:p.arguments.alias,principal:this.principal,createdAt:old?.createdAt??now,expires:now+Math.min(p.ttlMs??DAY,DAY),verifiedAt:old?.verifiedAt??0};
  if(!old||old.secret!==secret||now-old.verifiedAt>600000){
   const challenge=this.random(),body=JSON.stringify({type:"verification",challenge}),wid="msg_verification_"+this.random();
   this.lastSubscription.stage="verify_callback";
   let response;try{response=await this.post(url,signedHeaders(sub,wid,body,now),body,this.policy.eventCallbackHost);}catch(e){throw e instanceof EventError?e:callbackError("network_error");}
   this.lastSubscription.httpStatus=Number.isInteger(response.status)?response.status:null;
   let echoed;try{echoed=JSON.parse(response.body).challenge;}catch{}
   if(!success(response)||!safeEqual(echoed,challenge))throw callbackError("challenge_failed");
   sub.verifiedAt=this.now();
  }
  if(old&&old.secret!==secret){sub.previousSecret=old.secret;sub.previousUntil=this.now()+ROTATE;}else if(old?.previousSecret&&old.previousUntil>now){sub.previousSecret=old.previousSecret;sub.previousUntil=old.previousUntil;}
  this.lastSubscription.stage="persist";
  this.subs.set(id,sub);try{this.save();}catch(e){if(old)this.subs.set(id,old);else this.subs.delete(id);throw e;}
  return {id,refreshBefore:new Date(sub.expires).toISOString(),cursor:null,truncated:false};
 }
 unsubscribe(p){const {id}=this.identity(p,false);this.subs.delete(id);this.queue=this.queue.filter(x=>x.id!==id);this.save();return {};}
 enqueue(event){
  this.prune();if(event.name!==eventDefinition.name||!approvedAliases(this.policy).includes(event.data.alias))return;
  let matched=false;
  for(const sub of this.subs.values()){
   if(sub.alias!==event.data.alias)continue;
   if(Date.parse(event.timestamp)<sub.createdAt)continue;
   matched=true;
   if(this.queue.length>=QUEUE){this.dropped++;this.trace?.eventStage?.(event.eventId,"webhookOutcome","queue_full");continue;}
   if(this.queue.some(q=>q.id===sub.id&&q.event.eventId===event.eventId))continue;
   this.queue.push({id:sub.id,event,attempt:0,next:this.now(),deadline:Math.min(sub.expires,this.now()+60000)});this.trace?.mark(event.eventId,"webhookQueuedAt");this.trace?.eventStage?.(event.eventId,"webhookOutcome","queued");
  }
  if(!matched)this.trace?.eventStage?.(event.eventId,"webhookOutcome","no_eligible_subscription");
 }
 async tick(checkAccess){
  this.prune();const index=this.queue.findIndex(q=>q.next<=this.now());if(index<0)return;
  const q=this.queue[index],sub=this.subs.get(q.id);
  if(!sub){this.queue.splice(index,1);return;}
  // Recheck the enrolled group before every delivery, including retries.
  this.trace?.mark(q.event.eventId,"webhookAccessStartedAt");
  try{await checkAccess(sub.alias);}catch(e){if(/^(?:BALE_RECONNECT_BACKOFF|BALE_CONNECTION_FAILED|BALE_RPC_FAILED_LOADDIALOGS|BALE_RPC_FAILED_GETFULLGROUP|BALE_LOCAL_RPC_BUDGET|BALE_LOCAL_RPC_BUSY)$/.test(e?.code??"")){this.lastError="temporary_access_check_failure";this.trace?.eventStage?.(q.event.eventId,"webhookOutcome","temporary_access_check_failure");q.next=this.now()+5000;return;}this.lastError="group_access_unverified";this.trace?.eventStage?.(q.event.eventId,"webhookOutcome","group_access_unverified");this.queue.splice(index,1);this.dropped++;return;}
  this.trace?.eventStage?.(q.event.eventId,"webhookAccessFinishedAt");
  if(sub.expires<=this.now()){this.queue.splice(index,1);this.trace?.eventStage?.(q.event.eventId,"webhookOutcome","subscription_expired");return;}
  const body=JSON.stringify(q.event);let status=0;this.trace?.webhookStart(q.event.eventId);
  try{const response=await this.post(sub.url,signedHeaders(sub,q.event.eventId,body,this.now()),body,this.policy.eventCallbackHost);status=response.status;}catch(e){this.lastError=e instanceof EventError?e.reason:"network_error";}
  this.trace?.webhookEnd(q.event.eventId,status);
  if(status>=200&&status<300){this.trace?.eventStage?.(q.event.eventId,"webhookOutcome","accepted");this.queue.splice(index,1);this.delivered++;this.lastError=null;this.deliveredKeys.set(sub.id+":"+q.event.eventId,{id:sub.id,eventId:q.event.eventId,at:this.now()});while(this.deliveredKeys.size>1000)this.deliveredKeys.delete(this.deliveredKeys.keys().next().value);return;}
  if(status===410){this.trace?.eventStage?.(q.event.eventId,"webhookOutcome","callback_gone");this.subs.delete(sub.id);this.queue=this.queue.filter(x=>x.id!==sub.id);this.save();this.failed++;this.lastError="callback_gone";return;}
  q.attempt++;if((status===0||status===429||status>=500)&&q.attempt<3){this.trace?.eventStage?.(q.event.eventId,"webhookOutcome","retry_scheduled");q.next=this.now()+2000*2**q.attempt;return;}
  this.trace?.eventStage?.(q.event.eventId,"webhookOutcome","delivery_failed");this.queue.splice(index,1);this.failed++;this.lastError=status?"http_"+status:this.lastError;
 }
 subscriptionCount(alias){this.prune();return [...this.subs.values()].filter(s=>s.alias===alias).length;}
 status(){this.prune();return {eventAliases:approvedAliases(this.policy),subscriptionsByAlias:Object.fromEntries(approvedAliases(this.policy).map(alias=>[alias,this.subscriptionCount(alias)])),subscriptions:this.subs.size,queued:this.queue.length,delivered:this.delivered,failed:this.failed,dropped:this.dropped,lastError:this.lastError,callbackHostConfigured:!!this.policy.eventCallbackHost,subscriptionAttempts:this.subscriptionAttempts,lastSubscription:this.lastSubscription};}
 hasDelivered(eventId){this.prune();return [...this.deliveredKeys.values()].some(v=>v.eventId===eventId);}
 clearQueue(){this.queue=[];this.deliveredKeys.clear();}
}
