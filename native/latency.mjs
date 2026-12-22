// In-memory, content-free diagnostics; never used for authorization or retries.
const TTL=15*60*1000,MAX=100;
const diff=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)?b-a:null;
export class LatencyTrace{
 constructor(now=Date.now){this.now=now;this.rows=new Map();}
 prune(){const cutoff=this.now()-TTL;for(const [k,v] of this.rows)if(v.receivedAt<cutoff)this.rows.delete(k);}
 receive(eventId,sourceAt){
  this.prune();if(this.rows.has(eventId))return;
  this.rows.set(eventId,{eventId,sourceAt,receivedAt:this.now(),webhookAttempts:0,replies:[]});
  while(this.rows.size>MAX)this.rows.delete(this.rows.keys().next().value);
 }
 mark(id,stage){const r=this.rows.get(id);if(r&&["verifyStartedAt","verifiedAt","webhookQueuedAt","webhookAccessStartedAt","webhookAcceptedAt"].includes(stage)&&r[stage]===undefined)r[stage]=this.now();}
 verificationOutcome(id,outcome){const r=this.rows.get(id);if(r&&["source_mismatch","unsupported_or_ineligible_content","verified","history_message_not_found","verification_error"].includes(outcome))r.verificationOutcome=outcome;}
 imageOutcome(id,outcome){const r=this.rows.get(id);if(r&&["eligible","not_document","unsupported_image_type","image_size_invalid_or_over_limit","invalid_file_id","invalid_access_hash","invalid_source_identity","images_disabled"].includes(outcome))r.imageOutcome=outcome;}
 webhookStart(id){const r=this.rows.get(id);if(!r)return;r.webhookAttempts++;r.webhookFirstPostAt??=this.now();r.webhookLastPostAt=this.now();}
 webhookEnd(id,status){const r=this.rows.get(id);if(!r)return;r.webhookLastResponseAt=this.now();r.webhookLastStatus=Number.isInteger(status)&&status>=100&&status<=599?status:null;if(status>=200&&status<300)this.mark(id,"webhookAcceptedAt");}
 beginReply(id){this.prune();const r=this.rows.get(id);if(!r)return null;const a={receivedAt:this.now()};r.replies.push(a);if(r.replies.length>3)r.replies.shift();return a;}
 stage(a,key){if(a&&["startedAt","sendStartedAt","sendFinishedAt","finishedAt"].includes(key))a[key]??=this.now();}
 finish(a,outcome){if(!a)return;this.stage(a,"finishedAt");a.outcome=typeof outcome==="string"&&/^[A-Z_0-9]{1,80}$/.test(outcome)?outcome:outcome==="sent_verified"?"sent_verified":"not_verified";}
 status(limit=10){this.prune();return {retentionSeconds:TTL/1000,maxEvents:MAX,clock:"server epoch milliseconds; source timestamp may have clock skew",events:[...this.rows.values()].slice(-limit).reverse().map(r=>({...r,replies:r.replies.map(a=>({...a,durationsMs:{webhookAckToTool:diff(r.webhookAcceptedAt,a.receivedAt),serverQueue:diff(a.receivedAt,a.startedAt),preSend:diff(a.startedAt,a.sendStartedAt),sendAndVerify:diff(a.sendStartedAt,a.sendFinishedAt),toolTotal:diff(a.receivedAt,a.finishedAt),receiveToVerifiedSend:a.outcome==="sent_verified"?diff(r.receivedAt,a.sendFinishedAt):null,sourceToVerifiedSend:a.outcome==="sent_verified"?diff(r.sourceAt,a.sendFinishedAt):null}})),durationsMs:{sourceToReceive:diff(r.sourceAt,r.receivedAt),receiveToVerifyStart:diff(r.receivedAt,r.verifyStartedAt),verification:diff(r.verifyStartedAt,r.verifiedAt),verifiedToFirstPost:diff(r.verifiedAt,r.webhookFirstPostAt),webhookQueueAndAccess:diff(r.webhookQueuedAt,r.webhookFirstPostAt),firstPostToAck:diff(r.webhookFirstPostAt,r.webhookAcceptedAt),lastPostToResponse:diff(r.webhookLastPostAt,r.webhookLastResponseAt)}}))};}
}
