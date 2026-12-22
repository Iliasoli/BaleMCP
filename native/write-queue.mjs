import {requireThat,textValue,parseRef} from "./policy.mjs";
import {MANUAL_COOLDOWN_MS} from "./auto-reply.mjs";
export const QUEUE_MAX=20,QUEUE_TTL_MS=7200000,QUEUE_MIN_SECONDS=MANUAL_COOLDOWN_MS/1000,QUEUE_MAX_SECONDS=300;
const exact=(x,keys)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
export function canonicalBatch(input){
 requireThat(exact(input,["items","intervalSeconds"])&&Array.isArray(input.items)&&input.items.length>=1&&input.items.length<=QUEUE_MAX,"INVALID_QUEUE");
 requireThat(Number.isInteger(input.intervalSeconds)&&input.intervalSeconds>=QUEUE_MIN_SECONDS&&input.intervalSeconds<=QUEUE_MAX_SECONDS,"INVALID_QUEUE_INTERVAL");
 const deletes=new Set();
 const items=input.items.map(x=>{
  if(x?.kind==="send"){requireThat(exact(x,["kind","text"]),"INVALID_QUEUE_ITEM");return {kind:"send",text:textValue(x.text)};}
  if(x?.kind==="delete"){requireThat(exact(x,["kind","messageRef"])&&typeof x.messageRef==="string","INVALID_QUEUE_ITEM");const p=parseRef(x.messageRef),messageRef=p.rid+"|"+p.date;requireThat(!deletes.has(messageRef),"DUPLICATE_DELETE_TARGET");deletes.add(messageRef);return {kind:"delete",messageRef};}
  requireThat(false,"INVALID_QUEUE_ITEM");
 });
 return {items,intervalSeconds:input.intervalSeconds};
}
export function queueDueAt(journal,backoffUntil,now,intervalMs=MANUAL_COOLDOWN_MS){
 const last=journal.reduce((m,x)=>Number.isSafeInteger(x.at)?Math.max(m,x.at):m,0);
 return Math.max(now,last+Math.max(MANUAL_COOLDOWN_MS,intervalMs),Number.isSafeInteger(backoffUntil)?backoffUntil:0);
}
export class WriteQueue{
 constructor(now=Date.now){this.now=now;this.job=null;}
 active(){return this.job?.status==="running";}
 start(id,alias,batch){
  requireThat(!this.active(),"QUEUE_ALREADY_ACTIVE");
  const plan=canonicalBatch(batch),now=this.now();
  this.job={id,alias,plan,status:"running",createdAt:now,expiresAt:now+QUEUE_TTL_MS,nextAt:now,index:0,results:[],reason:null};
  return this.status();
 }
 cancel(reason="CANCELLED_BY_OWNER"){if(this.active()){this.job.status="cancelled";this.job.reason=reason;}return this.status();}
 status(){const j=this.job;if(!j)return {status:"idle",maxItems:QUEUE_MAX,minIntervalSeconds:QUEUE_MIN_SECONDS,maxIntervalSeconds:QUEUE_MAX_SECONDS,persistent:false};
  return {queueId:j.id,alias:j.alias,status:j.status,total:j.plan.items.length,completed:j.results.filter(x=>x.status==="sent_verified"||x.status==="delete_acknowledged").length,attempted:j.results.length,remaining:j.plan.items.length-j.results.length,intervalSeconds:j.plan.intervalSeconds,createdAt:new Date(j.createdAt).toISOString(),expiresAt:new Date(j.expiresAt).toISOString(),nextAt:this.active()?new Date(j.nextAt).toISOString():null,reason:j.reason,results:j.results.map(x=>({...x})),persistent:false};}
 async tick({enabled,journal,backoffUntil,run,codeOf=e=>e?.code??"QUEUE_ERROR"}){
  if(!this.active())return;
  const j=this.job,now=this.now();
  if(!enabled){this.cancel("QUEUE_DISABLED");return;}
  if(now>=j.expiresAt){this.cancel("QUEUE_EXPIRED");return;}
  j.nextAt=Math.max(j.nextAt,queueDueAt(journal,backoffUntil,now,j.plan.intervalSeconds*1000));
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
