import {requireThat,textValue,parseRef} from "./policy.mjs";
import {MANUAL_COOLDOWN_MS,writeDueAt} from "./auto-reply.mjs";
export const RANGE_MAX=300,RANGE_TTL_MS=4*60*60*1000;
export const QUEUE_MAX=100,QUEUE_SEND_MAX=20,QUEUE_TTL_MS=7200000,QUEUE_MIN_SECONDS=MANUAL_COOLDOWN_MS/1000,QUEUE_MAX_SECONDS=300;
const exact=(x,keys)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
export function canonicalBatch(input,minSeconds=QUEUE_MIN_SECONDS){
 const delayed=Object.hasOwn(input??{},"delaySeconds");
 const delay=delayed?input.delaySeconds:0;
 requireThat(Number.isInteger(delay)&&delay>=0&&delay<=3600,"INVALID_QUEUE_DELAY");
 requireThat(exact(input,delayed?["items","intervalSeconds","delaySeconds"]:["items","intervalSeconds"])&&Array.isArray(input.items)&&input.items.length>=1&&input.items.length<=QUEUE_MAX,"INVALID_QUEUE");
 requireThat(Number.isInteger(input.intervalSeconds)&&minSeconds>=5&&input.intervalSeconds>=minSeconds&&input.intervalSeconds<=QUEUE_MAX_SECONDS,"INVALID_QUEUE_INTERVAL");
 requireThat((delay+(input.items.length-1)*input.intervalSeconds)*1000<QUEUE_TTL_MS,"QUEUE_DURATION_TOO_LONG");
 requireThat(input.items.filter(x=>x?.kind==="send").length<=QUEUE_SEND_MAX,"QUEUE_SEND_LIMIT");
 const deletes=new Set();
 const items=input.items.map(x=>{
  if(x?.kind==="send"){requireThat(exact(x,["kind","text"]),"INVALID_QUEUE_ITEM");return {kind:"send",text:textValue(x.text)};}
  if(x?.kind==="delete"){requireThat(exact(x,["kind","messageRef"])&&typeof x.messageRef==="string","INVALID_QUEUE_ITEM");const p=parseRef(x.messageRef),messageRef=p.rid+"|"+p.date;requireThat(!deletes.has(messageRef),"DUPLICATE_DELETE_TARGET");deletes.add(messageRef);return {kind:"delete",messageRef};}
  requireThat(false,"INVALID_QUEUE_ITEM");
 });
 return {items,intervalSeconds:input.intervalSeconds,...(delayed?{delaySeconds:delay}:{})};
}
export function queueDueAt(journal,backoffUntil,now,intervalMs=MANUAL_COOLDOWN_MS,minMs=MANUAL_COOLDOWN_MS){
 const last=journal.reduce((m,x)=>Number.isSafeInteger(x.at)?Math.max(m,x.at):m,0);
 return Math.max(now,last?last+intervalMs:0,writeDueAt(journal,false,minMs),Number.isSafeInteger(backoffUntil)?backoffUntil:0);
}
export class WriteQueue{
 constructor(now=Date.now,minSeconds=QUEUE_MIN_SECONDS){this.now=now;this.minSeconds=minSeconds;this.job=null;}
 active(){return ["running","paused"].includes(this.job?.status);}
 pause(){
  requireThat(this.job?.status==="running","QUEUE_NOT_RUNNING");
  this.job.status="paused";
  return this.status();
 }
 resume(){
  requireThat(this.job?.status==="paused","QUEUE_NOT_PAUSED");
  if(this.now()>=this.job.expiresAt)return this.cancel("QUEUE_EXPIRED");
  this.job.status="running";
  this.job.nextAt=Math.max(this.job.nextAt,this.now());
  return this.status();
 }
 start(id,alias,batch,digests=new Map()){
  requireThat(!this.active(),"QUEUE_ALREADY_ACTIVE");
  return this.#begin(id,alias,canonicalBatch(batch,this.minSeconds),digests,QUEUE_TTL_MS,false);
 }
 // Range jobs can only be constructed from the server's frozen draft.
 startRange(id,alias,intervalSeconds,digests){
  requireThat(!this.active(),"QUEUE_ALREADY_ACTIVE");
  requireThat(digests instanceof Map&&digests.size>0&&digests.size<=RANGE_MAX,"INVALID_RANGE");
  requireThat(Number.isInteger(intervalSeconds)&&intervalSeconds>=this.minSeconds&&intervalSeconds<=30,"INVALID_QUEUE_INTERVAL");
  const items=[...digests.keys()].map(messageRef=>({kind:"delete",messageRef}));
  return this.#begin(id,alias,{items,intervalSeconds},new Map(digests),RANGE_TTL_MS,true);
 }
 #begin(id,alias,plan,digests,ttl,range){
  const now=this.now();
  this.job={id,alias,plan,digests,range,status:"running",createdAt:now,expiresAt:now+ttl,nextAt:now+(plan.delaySeconds??0)*1000,index:0,results:[],reason:null};
  return this.status();
 }
 cancel(reason="CANCELLED_BY_OWNER"){if(this.active()){this.job.status="cancelled";this.job.reason=reason;}return this.status();}
 status(){const j=this.job;if(!j)return {status:"idle",maxItems:QUEUE_MAX,minIntervalSeconds:this.minSeconds,maxIntervalSeconds:QUEUE_MAX_SECONDS,persistent:false};
  return {queueId:j.id,alias:j.alias,rangeDelete:j.range,status:j.status,total:j.plan.items.length,completed:j.results.filter(x=>x.status==="sent_verified"||x.status==="delete_acknowledged").length,attempted:j.results.length,remaining:j.plan.items.length-j.results.length,intervalSeconds:j.plan.intervalSeconds,createdAt:new Date(j.createdAt).toISOString(),expiresAt:new Date(j.expiresAt).toISOString(),nextAt:j.status==="running"?new Date(j.nextAt).toISOString():null,reason:j.reason,results:j.results.map(x=>({...x})),persistent:false};}
 async tick({enabled,journal,backoffUntil,run,codeOf=e=>e?.code??"QUEUE_ERROR"}){
  if(!this.active())return;
  const j=this.job,now=this.now();
  if(!enabled){this.cancel("QUEUE_DISABLED");return;}
  if(now>=j.expiresAt){this.cancel("QUEUE_EXPIRED");return;}
  if(j.status==="paused")return;
  j.nextAt=Math.max(j.nextAt,queueDueAt(journal,backoffUntil,now,j.plan.intervalSeconds*1000,this.minSeconds*1000));
  if(now<j.nextAt)return;
  const index=j.index,item=j.plan.items[index];let result;
  try{result=await run(j,item,index);}
  catch(e){const code=codeOf(e);if(code==="WRITE_RATE_LIMIT"||code==="AUTO_REPLY_BACKOFF"){j.nextAt=this.now()+MANUAL_COOLDOWN_MS;return;}result={status:"failed",error:code};}
  const success=item.kind==="send"?result?.status==="sent_verified":result?.status==="delete_acknowledged";
  j.results.push({index:index+1,kind:item.kind,status:result?.status??"delivery_unknown",...(result?.messageRef?{messageRef:result.messageRef}:{}),...(result?.error?{error:result.error}:{}),...(result?.diagnostics?{diagnostics:result.diagnostics}:{}),...(result?.verification?{verification:result.verification}:{}),finishedAt:new Date(this.now()).toISOString()});
  j.index++;
  if(!success){j.status="stopped";j.reason=result?.error??result?.status??"DELIVERY_UNKNOWN";return;}
  if(j.index>=j.plan.items.length){j.status="completed";return;}
  j.nextAt=this.now()+j.plan.intervalSeconds*1000;
 }
}
