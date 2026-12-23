// In-memory, content-free diagnostics; never used for authorization or retries.
const TTL=15*60*1000,MAX=100,MAX_CALLS=200;
const safeLabel=(s,fallback="unknown")=>typeof s==="string"&&/^[A-Za-z0-9_]{1,80}$/.test(s)?s:fallback;
const duration=(a,b)=>{const n=diff(a,b);return n!==null&&n>=0?n:null;};
function stats(values){const a=values.filter(x=>Number.isFinite(x)&&x>=0).sort((a,b)=>a-b);return {samples:a.length,p50Ms:a.length?a[Math.ceil(a.length*.5)-1]:null,p95Ms:a.length?a[Math.ceil(a.length*.95)-1]:null,maxMs:a.length?a.at(-1):null};}
const diff=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)?b-a:null;
export class LatencyTrace{
 constructor(now=Date.now){this.now=now;this.rows=new Map();this.calls=[];this.rpcs=[];this.jobs=[];}
 prune(){const cutoff=this.now()-TTL;for(const [k,v] of this.rows)if(v.receivedAt<cutoff)this.rows.delete(k);for(const key of ["calls","rpcs","jobs"])this[key]=this[key].filter(v=>v.receivedAt>=cutoff);}
 receive(eventId,sourceAt,sourceKind="group"){
  this.prune();if(this.rows.has(eventId))return;
  this.rows.set(eventId,{eventId,sourceAt,sourceKind:["group","channel","private"].includes(sourceKind)?sourceKind:"unknown",receivedAt:this.now(),webhookAttempts:0,replies:[],verificationAttempts:[],accessAttempts:[],webhookPosts:[],images:[]});
  while(this.rows.size>MAX)this.rows.delete(this.rows.keys().next().value);
 }
 mark(id,stage){const r=this.rows.get(id);if(r&&["verifyStartedAt","verifiedAt","webhookQueuedAt","webhookAccessStartedAt","webhookAcceptedAt"].includes(stage)&&r[stage]===undefined)r[stage]=this.now();}
 verificationOutcome(id,outcome){const r=this.rows.get(id);if(r&&["source_mismatch","unsupported_or_ineligible_content","verified","history_message_not_found","verification_error"].includes(outcome))r.verificationOutcome=outcome;}
 imageOutcome(id,outcome){const r=this.rows.get(id);if(r&&["eligible","not_document","unsupported_image_type","image_size_invalid_or_over_limit","invalid_file_id","invalid_access_hash","invalid_source_identity","images_disabled"].includes(outcome))r.imageOutcome=outcome;}
 webhookStart(id){const r=this.rows.get(id);if(!r)return;r.webhookAttempts++;r.webhookFirstPostAt??=this.now();r.webhookLastPostAt=this.now();r.webhookPosts.push({startedAt:this.now()});if(r.webhookPosts.length>12)r.webhookPosts.shift();}
 webhookEnd(id,status){const r=this.rows.get(id);if(!r)return;r.webhookLastResponseAt=this.now();r.webhookLastStatus=Number.isInteger(status)&&status>=100&&status<=599?status:null;const p=r.webhookPosts.at(-1);if(p){p.finishedAt=this.now();p.status=r.webhookLastStatus;}if(status>=200&&status<300)this.mark(id,"webhookAcceptedAt");}
 beginReply(id){this.prune();const r=this.rows.get(id);if(!r)return null;const a={receivedAt:this.now()};r.replies.push(a);if(r.replies.length>3)r.replies.shift();return a;}
 stage(a,key){if(a&&["startedAt","groupCheckedAt","targetCheckedAt","authorizedAt","sendStartedAt","sendFinishedAt","finishedAt"].includes(key))a[key]??=this.now();}
 editRecovery(a,outcome,count){if(a&&["refresh_required","revision_verified"].includes(outcome)&&Number.isInteger(count)&&count>=1&&count<=2)a.editRecovery={outcome,refreshNumber:count,at:this.now()};}
 finish(a,outcome){if(!a)return;this.stage(a,"finishedAt");a.outcome=typeof outcome==="string"&&/^[A-Z_0-9]{1,80}$/.test(outcome)?outcome:outcome==="sent_verified"?"sent_verified":"not_verified";}
 accessAttempt(id,startedAt,finishedAt,outcome,retryAt=null){
  const r=this.rows.get(id);if(!r)return;
  r.accessAttempts.push({startedAt,finishedAt,outcome:safeLabel(outcome),...(Number.isFinite(retryAt)?{retryAt}:{})});
  if(r.accessAttempts.length>6)r.accessAttempts.shift();
 }
 contentKind(id,kind){
  const r=this.rows.get(id);
  if(r&&["text","photo","video","voice","audio","gif","file","sticker","animated_sticker","long_text","poll","unknown"].includes(kind))r.contentKind=kind;
 }
 verificationStart(id){const r=this.rows.get(id);if(!r)return;this.mark(id,"verifyStartedAt");r.verificationAttempts.push({startedAt:this.now()});if(r.verificationAttempts.length>4)r.verificationAttempts.shift();}
 verificationEnd(id,outcome,retryAt=null){const r=this.rows.get(id),a=r?.verificationAttempts.at(-1);if(a&&a.finishedAt===undefined){a.finishedAt=this.now();a.outcome=safeLabel(outcome);if(Number.isFinite(retryAt))a.retryAt=retryAt;}}
 eventStage(id,stage,value){const r=this.rows.get(id);if(!r)return;if(["accessStartedAt","accessFinishedAt","webhookAccessFinishedAt"].includes(stage))r[stage]??=this.now();if(stage==="webhookOutcome")r.webhookOutcome=safeLabel(value);if(stage==="replyTrigger"&&["name","reply_to_account","none"].includes(value))r.replyTrigger=value;}
 record(bucket,name,eventId=null){this.prune();const a={name:safeLabel(name),receivedAt:this.now()};this[bucket].push(a);if(this[bucket].length>MAX_CALLS)this[bucket].shift();const r=eventId?this.rows.get(eventId):null;if(r&&name==="bale_read_event_image"){r.images.push(a);if(r.images.length>3)r.images.shift();}return a;}
 callStart(name,eventId){return this.record("calls",name,eventId);}
 rpcStart(method){return this.record("rpcs",method);}
 jobStart(name){return this.record("jobs",name);}
 span(a,key){if(a&&["startedAt","readyAt","wireStartedAt","wireFinishedAt","finishedAt"].includes(key))a[key]??=this.now();}
 spanEnd(a,outcome){if(!a)return;this.span(a,"finishedAt");a.outcome=safeLabel(outcome);}
 spanView(a){return {...a,durationsMs:{queue:duration(a.receivedAt,a.startedAt),connectionAndPacing:duration(a.startedAt,a.wireStartedAt),wire:duration(a.wireStartedAt,a.wireFinishedAt),execution:duration(a.startedAt,a.finishedAt),total:duration(a.receivedAt,a.finishedAt)}};}
 diagnostics(){this.prune();const summarize=rows=>Object.fromEntries([...new Set(rows.map(a=>a.name))].map(name=>{const x=rows.filter(a=>a.name===name);return [name,{count:x.length,completed:x.filter(a=>a.finishedAt!==undefined).length,total:stats(x.map(a=>duration(a.receivedAt,a.finishedAt))),queue:stats(x.map(a=>duration(a.receivedAt,a.startedAt))),wire:stats(x.map(a=>duration(a.wireStartedAt,a.wireFinishedAt))),connectionAndPacing:stats(x.map(a=>duration(a.startedAt,a.wireStartedAt)))}];}));return {scope:"server-observed only; host queue, model reasoning, host approvals and device receipt are not observable",maxSpansPerKind:MAX_CALLS,tools:summarize(this.calls),rpcs:summarize(this.rpcs),jobs:summarize(this.jobs),recentTools:this.calls.slice(-20).reverse().map(a=>this.spanView(a)),recentRpcs:this.rpcs.slice(-30).reverse().map(a=>this.spanView(a)),recentJobs:this.jobs.slice(-10).reverse().map(a=>this.spanView(a))};}
 explain(r){const a=r.replies.at(-1),image=r.images.at(-1);const phases={nativeArrival:duration(r.sourceAt,r.receivedAt),nativeQueue:duration(r.receivedAt,r.verifyStartedAt),verification:duration(r.verifyStartedAt,r.verifiedAt),webhookPreparation:duration(r.verifiedAt,r.webhookFirstPostAt),webhookDelivery:duration(r.webhookFirstPostAt,r.webhookAcceptedAt),hostUnobservedGap:duration(r.webhookAcceptedAt,image?.receivedAt??a?.receivedAt),imageTool:duration(image?.receivedAt,image?.finishedAt),afterImageUnobservedGap:duration(image?.finishedAt,a?.receivedAt),replyServerQueue:duration(a?.receivedAt,a?.startedAt),replyPreSend:duration(a?.startedAt,a?.sendStartedAt),sendAndVerify:duration(a?.sendStartedAt,a?.sendFinishedAt)};const ranked=Object.entries(phases).filter(([,v])=>v!==null).sort((a,b)=>b[1]-a[1]);return {phasesMs:phases,largestObservedPhase:ranked[0]?.[0]??null,hostGapIsNotThinkingTime:true,sourceClockMayDiffer:true,accessFailure:r.accessAttempts.filter(x=>x.outcome!=="verified").at(-1)??null,verificationAttemptWorkMs:r.verificationAttempts.reduce((sum,x)=>sum+(duration(x.startedAt,x.finishedAt)??0),0),state:a?.outcome??(a?"reply_in_progress":r.replyTrigger==="none"?"not_addressed":r.webhookAcceptedAt!==undefined?"accepted_no_reply_tool_observed":r.webhookOutcome??r.verificationOutcome??"received")};}
 status(limit=10){this.prune();return {retentionSeconds:TTL/1000,maxEvents:MAX,clock:"server epoch milliseconds; source timestamp may have clock skew",diagnostics:this.diagnostics(),events:[...this.rows.values()].slice(-limit).reverse().map(r=>({...r,analysis:this.explain(r),replies:r.replies.map(a=>({...a,durationsMs:{webhookAckToTool:diff(r.webhookAcceptedAt,a.receivedAt),serverQueue:diff(a.receivedAt,a.startedAt),preSend:diff(a.startedAt,a.sendStartedAt),sendAndVerify:diff(a.sendStartedAt,a.sendFinishedAt),toolTotal:diff(a.receivedAt,a.finishedAt),receiveToVerifiedSend:a.outcome==="sent_verified"?diff(r.receivedAt,a.sendFinishedAt):null,sourceToVerifiedSend:a.outcome==="sent_verified"?diff(r.sourceAt,a.sendFinishedAt):null}})),durationsMs:{sourceToReceive:diff(r.sourceAt,r.receivedAt),receiveToVerifyStart:diff(r.receivedAt,r.verifyStartedAt),verification:diff(r.verifyStartedAt,r.verifiedAt),verifiedToFirstPost:diff(r.verifiedAt,r.webhookFirstPostAt),webhookQueueAndAccess:diff(r.webhookQueuedAt,r.webhookFirstPostAt),firstPostToAck:diff(r.webhookFirstPostAt,r.webhookAcceptedAt),lastPostToResponse:diff(r.webhookLastPostAt,r.webhookLastResponseAt)}}))};}
}
