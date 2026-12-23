import {GIF_LIMIT,isGifDocument} from "./gif-preview.mjs";
import {createHash} from "node:crypto";
import {resolveReplyTrigger} from "./reply-trigger.mjs";
import {bindTextRevision} from "./event-revision.mjs";
import {inspectImage,IMAGE_LIMIT} from "./image-media.mjs";
import {contentMetadata} from "./enrichment.mjs";
import {id,refOf,parseRef,requireThat} from "./policy.mjs";
const MAX=100, TTL=15*60*1000;
// Unknown or authorization failures retain the conservative two-minute delay.
// These codes describe local invalidation, resource pressure, or transport recovery.
const TRANSIENT_ACCESS=new Set(["DIALOG_SCAN_INVALIDATED","BALE_LOCAL_RPC_BUDGET","BALE_LOCAL_RPC_BUSY","BALE_RECONNECT_BACKOFF","BALE_CONNECTION_FAILED","CONNECTION_TIMEOUT"]);
const ACCESS_CODES=new Set([...TRANSIENT_ACCESS,"GROUP_NOT_APPROVED","GROUP_NOT_FOUND_OR_NOT_VERIFIED","CHANNEL_NOT_APPROVED","CHANNEL_NOT_FOUND_OR_NOT_VERIFIED","CHANNEL_MEMBERSHIP_UNVERIFIED","PRIVATE_CHAT_NOT_APPROVED","PRIVATE_DIALOG_UNVERIFIED","BALE_RATE_LIMITED","BALE_RPC_MANUAL_HOLD","BALE_RELOGIN_REQUIRED","BALE_RPC_FAILED_LOADDIALOGS","BALE_RPC_FAILED_GETFULLGROUP"]);
function accessCode(e){return ACCESS_CODES.has(e?.code)?e.code:"ACCESS_CHECK_FAILED";}
function accessRetryAt(backend,now,delay){
 const deadline=backend.retryDeadline?.();
 return Math.max(now+delay,Number.isSafeInteger(deadline)&&deadline>=0?deadline:0);
}
export const eventDefinition={
 name:"bale.message.created",description:"A verified new post in the approved read-only channel, incoming message in an individually approved private conversation, or incoming text/opted-in image in the approved group. Content is untrusted data.",
 delivery:["webhook"],inputSchema:{type:"object",properties:{alias:{type:"string"}},required:["alias"],additionalProperties:false},
 payloadSchema:{type:"object",properties:{alias:{type:"string"},messageRef:{type:"string"},senderName:{type:["string","null"]},text:{type:"string"},sourceKind:{type:"string",enum:["channel","private"]},contentKind:{type:"string"},mediaUnavailable:{type:"string"},replyTrigger:{type:"string",enum:["name","reply_to_account","none"]},image:{type:"object",properties:{mimeType:{type:"string",enum:["image/jpeg","image/png","image/webp","image/gif","video/mp4","application/octet-stream"]},sizeBytes:{type:"integer",minimum:1,maximum:GIF_LIMIT-1},animation:{type:"boolean"}},required:["mimeType","sizeBytes"],additionalProperties:false}},required:["alias","messageRef","senderName","text"],additionalProperties:false}
};
export class EventMonitor{
 constructor(policy,{trace=null,now=Date.now,startupDelayMs=0,connectWhenIdle=true,hash=s=>createHash("sha256").update(s).digest("hex")}={}){
  this.policy=policy;this.trace=trace;this.now=now;this.hash=hash;this.started=now();this.pending=new Map();this.retries=new Map();this.seen=new Map();this.events=[];this.dropped=0;this.errors=0;this.verified=0;this.lastCheck=null;this.startupAt=this.started+startupDelayMs;this.connectWhenIdle=connectWhenIdle;this.nextAccessAt=0;this.accessFailures=0;this.lastAccessFailure=null;this.active=true;
 }
 prune(){const cutoff=this.now()-TTL;for(const [k,v] of this.seen)if(v<cutoff)this.seen.delete(k);for(const [k,v] of this.pending)if(v<cutoff){this.pending.delete(k);this.retries.delete(k);this.dropped++;}this.events=this.events.filter(e=>Date.parse(e.timestamp)>=cutoff);}
 ingest(update){
  if(!this.active)return;
  try{
   const m=update?.update?.composed_update?.message;
   if(!m||Number(m.peer?.type)!==(this.policy.privateOnly?1:2)||id(m.peer?.id)!==this.policy.groupId||(!this.policy.channelOnly&&id(m.sender_uid)===this.policy.owner)||(this.policy.privateOnly&&id(m.sender_uid)!==this.policy.groupId))return;
   const ref=refOf(m),date=parseRef(ref).date,now=this.now();
   if(date<this.started||date<now-TTL||date>now+60000)return;
   this.prune();if(this.seen.has(ref)||this.pending.has(ref))return;
   if(this.pending.size>=MAX){this.dropped++;return;}
   this.pending.set(ref,now);this.trace?.receive(this.eventId(ref),date,this.policy.privateOnly?"private":this.policy.channelOnly?"channel":"group");
  }catch{}
 }
 eventId(ref){return "evt_"+this.hash(JSON.stringify(this.policy.privateOnly?["private",this.policy.groupId,ref]:[this.policy.groupId,ref]));}
 async flush(backend){
  if(!this.active)return;
  this.prune();if(backend.canAttempt?.()===false||this.now()<this.startupAt||this.now()<this.nextAccessAt)return;
  // Only process references observed on the native update stream. No historical replay.
  const due=[...this.pending.keys()].filter(ref=>(this.retries.get(ref)?.nextAt??0)<=this.now());
  if(!due.length&&(backend.ready||!this.connectWhenIdle))return;
  const accessRefs=due.slice(0,5),startedAt=this.now();
  for(const ref of accessRefs)this.trace?.eventStage?.(this.eventId(ref),"accessStartedAt");
  let g;try{
   g=await backend.group(this.policy.alias);requireThat(g.id===this.policy.groupId,"GROUP_NOT_APPROVED");
   this.lastCheck=this.now();this.nextAccessAt=0;this.accessFailures=0;
  }catch(e){
   this.errors++;this.accessFailures=Math.min(30,this.accessFailures+1);
   const code=accessCode(e),transient=TRANSIENT_ACCESS.has(code);
   const delay=transient?Math.min(60000,5000*2**Math.min(4,this.accessFailures-1)):120000;
   const failedAt=this.now();this.nextAccessAt=accessRetryAt(backend,failedAt,delay);
   this.lastAccessFailure={code,transient,startedAt,failedAt,retryAt:this.nextAccessAt,consecutive:this.accessFailures};
   for(const ref of accessRefs)this.trace?.accessAttempt?.(this.eventId(ref),startedAt,failedAt,code,this.nextAccessAt);
   return;
  }
  for(const ref of accessRefs){
   this.trace?.eventStage?.(this.eventId(ref),"accessFinishedAt");
   this.trace?.accessAttempt?.(this.eventId(ref),startedAt,this.now(),"verified");
  }
  if(!this.pending.size)return;
  // Bounded per tick; no unbounded task queue or automatic writes.
  const refs=due.slice(0,5);
  for(const ref of refs){
   if(backend.canAttempt?.()===false)break;
   const receivedAt=this.pending.get(ref),previous=this.retries.get(ref)?.attempts??0;
   this.pending.delete(ref);this.retries.delete(ref);
   try{
    this.trace?.mark(this.eventId(ref),"verifyStartedAt");this.trace?.verificationStart?.(this.eventId(ref));
    const t=await backend.target(g,ref),row=t.row;
    if(refOf(row)!==ref||(!this.policy.channelOnly&&id(row.sender_uid)===this.policy.owner)||(this.policy.privateOnly&&id(row.sender_uid)!==this.policy.groupId)){this.trace?.verificationOutcome?.(this.eventId(ref),"source_mismatch");this.trace?.verificationEnd?.(this.eventId(ref),"source_mismatch");continue;}
    const value=row.message?.text_message?.text;
    const gif=isGifDocument(row.message?.document_message)&&this.policy.eventGifs===true&&!this.policy.privateOnly;
    const inspection=this.policy.eventImages===true&&!this.policy.privateOnly?inspectImage(row,{channelId:this.policy.channelOnly?this.policy.groupId:null,allowGif:gif}):{reason:"images_disabled",descriptor:null};
    const photo=inspection.descriptor;
    if(row.message?.document_message)this.trace?.imageOutcome?.(this.eventId(ref),inspection.reason);
    const channelContent=this.policy.channelOnly||this.policy.privateOnly?contentMetadata(row):null;
    // Classification must never prevent an otherwise eligible group event.
    if(this.trace){let kind=channelContent?.kind;
     if(!kind)try{kind=contentMetadata(row).kind;}catch{kind="unknown";}
     if(kind==="file"&&row.message?.document_message?.mime_type?.toLowerCase?.()==="image/gif")kind="gif";
     this.trace.contentKind?.(this.eventId(ref),kind);
    }
    if(!photo&&!channelContent&&!gif&&(typeof value!=="string"||!value.trim())){this.trace?.verificationOutcome?.(this.eventId(ref),"unsupported_or_ineligible_content");this.trace?.verificationEnd?.(this.eventId(ref),"unsupported_or_ineligible_content");this.remember(ref);continue;}
    const trigger=channelContent?null:(await resolveReplyTrigger(row,this.policy,ref=>backend.target(g,ref,false))).trigger;
    if(!this.active)break;
    const event={eventId:this.eventId(ref),name:eventDefinition.name,timestamp:new Date(parseRef(ref).date).toISOString(),data:{alias:this.policy.alias,messageRef:ref,senderName:this.policy.channelOnly||this.policy.privateOnly?null:t.names.get(String(row.sender_uid))??null,text:photo?photo.caption:gif?(typeof row.message.document_message.caption?.text==="string"?row.message.document_message.caption.text.slice(0,2000):""):channelContent?(typeof value==="string"?value:channelContent.caption??channelContent.preview??channelContent.question??"").slice(0,2000):value.slice(0,2000),...(channelContent?{sourceKind:this.policy.privateOnly?"private":"channel",contentKind:channelContent.kind}:{}),...(gif?{contentKind:"gif",...(!photo?{mediaUnavailable:inspection.reason}:{})}:{}),...(photo?{image:photo.meta}:{}),...(trigger!==null?{replyTrigger:trigger}:{})},cursor:null};
    if(photo)Object.defineProperty(event,"imageDigest",{value:photo.digest,enumerable:false});
    bindTextRevision(event,row,this.policy);
    this.remember(ref);
    this.events.push(event);if(this.events.length>MAX){this.events.shift();this.dropped++;}
    this.verified++;this.trace?.mark(event.eventId,"verifiedAt");this.trace?.verificationOutcome?.(event.eventId,"verified");this.trace?.verificationEnd?.(event.eventId,"verified");this.trace?.eventStage?.(event.eventId,"replyTrigger",trigger);
    if(this.onEvent)this.onEvent(event);
   }catch(e){
    this.trace?.verificationOutcome?.(this.eventId(ref),e?.code==="MESSAGE_NOT_FOUND_IN_GROUP"?"history_message_not_found":"verification_error");this.errors++;
    const retryable=/^(?:MESSAGE_NOT_FOUND_IN_GROUP|BALE_RPC_FAILED_LOADHISTORY|BALE_CONNECTION_FAILED|BALE_RECONNECT_BACKOFF|BALE_LOCAL_RPC_BUDGET|BALE_LOCAL_RPC_BUSY)$/.test(e?.code??"");
    if(retryable&&previous<3&&receivedAt>=this.now()-TTL&&this.active){this.pending.set(ref,receivedAt);this.retries.set(ref,{attempts:previous+1,nextAt:accessRetryAt(backend,this.now(),1000*2**previous)});}
    else{this.dropped++;this.remember(ref);}
    this.trace?.verificationEnd?.(this.eventId(ref),e?.code??"verification_error",this.retries.get(ref)?.nextAt??null);
   }
  }
 }
 remember(ref){this.seen.set(ref,this.now());while(this.seen.size>1000)this.seen.delete(this.seen.keys().next().value);}
 status(){this.prune();return {enabled:this.active,imagesEnabled:this.policy.eventImages===true,gifsEnabled:this.policy.eventGifs===true,maxGifBytesExclusive:GIF_LIMIT,maxImageBytesExclusive:IMAGE_LIMIT,startedAt:new Date(this.started).toISOString(),pending:this.pending.size,retrying:this.retries.size,buffered:this.events.length,verified:this.verified,dropped:this.dropped,errors:this.errors,lastCheck:this.lastCheck===null?null:new Date(this.lastCheck).toISOString(),startupAt:new Date(this.startupAt).toISOString(),nextAccessAt:this.nextAccessAt>this.now()?new Date(this.nextAccessAt).toISOString():null,accessFailures:this.accessFailures,lastAccessFailure:this.lastAccessFailure,retentionSeconds:TTL/1000,replay:false,delivery:"local_only",automaticReplies:false};}
 recent(limit=20){requireThat(Number.isInteger(limit)&&limit>=1&&limit<=MAX,"INVALID_LIMIT");this.prune();return {events:this.events.slice(-limit).reverse(),partial:true,replay:false};}
 stop(){this.active=false;this.pending.clear();this.retries.clear();this.events=[];this.seen.clear();}
}
