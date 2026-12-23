import {channelList,channelFor} from "./channels.mjs";
import {randomBytes} from "node:crypto";
import {BoundedCache,DIALOG_TTL_MS,MESSAGE_TTL_MS} from "./memory-cache.mjs";
import {RpcLimiter} from "./rpc-limiter.mjs";
import {isRateLimited,safeRpcCode,safeMethod,loadRateLimit,recordRateLimit,rateLimitStatus} from "./rpc-recovery.mjs";
import {imageEligibility} from "./image-media.mjs";
import {mentionMatches} from "./mentions.mjs";
import {pollTarget,pollMetadata,createPayload,aggregateResult,pollMessagePayload,verifiedPollMessage,exactPollId} from "./poll.mjs";
import {observedIds,resolveObservedNames,contentMetadata,searchRows,activity} from "./enrichment.mjs";
import {SafeError,requireThat,id,groupCandidates,privateCandidates,requireGroup,requireOwner,refOf,parseRef,long,timestamp,messageText,exactQuote,verifiedSend,verifiedReaction} from "./policy.mjs";
const messaging="bale.messaging.v2.Messaging", abacus="bale.abacus.v1.Abacus";
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function timeout(p,ms){let timer;try{return await Promise.race([p,new Promise((_,rej)=>{timer=setTimeout(()=>rej(new SafeError("CONNECTION_TIMEOUT")),ms);})]);}finally{clearTimeout(timer);}}
export class Backend{
 constructor(session,policy,WebSocketConnection,{now=Date.now,rateLimit=null,persistRateLimit=()=>{},rpcGapMs=0,rpcWindowLimit=0,rpcSleep=sleep,trace=null}={}){this.trace=trace;this.rateLimit=loadRateLimit(rateLimit);this.persistRateLimit=persistRateLimit;this.session=session;this.policy=policy;this.WS=WebSocketConnection;this.ws=null;this.ready=false;this.verified=false;this.now=now;this.failures=0;this.nextAttemptAt=0;this.lastFailure=null;this.lastSuccessAt=null;this.reloginRequired=false;this.opening=null;this.dialogScan=null;this.channelVerifiedUntil=new Map();this.cacheEpoch=0;this.messageCache=new BoundedCache({now,maxEntries:200});this.historyCache=new BoundedCache({now,maxEntries:4});this.rpcCounts=Object.create(null);this.dialogCacheHits=0;this.dialogCacheMisses=0;this.rpcGapMs=rpcGapMs;this.limiter=new RpcLimiter({now,gapMs:rpcGapMs,maxRequests:rpcWindowLimit,sleep:rpcSleep});this.nameCache=new BoundedCache({now,ttl:DIALOG_TTL_MS,maxEntries:200,maxBytes:65536});}
 connectionStatus(){return {transportOpen:this.ready,accountVerified:this.ready&&this.verified,lastSuccessfulRpcAt:this.lastSuccessAt===null?null:new Date(this.lastSuccessAt).toISOString(),consecutiveFailures:this.failures,lastFailure:this.lastFailure,reloginRequired:this.reloginRequired,retryAt:this.retryDeadline()>this.now()?new Date(this.retryDeadline()).toISOString():null,rateLimit:rateLimitStatus(this.rateLimit,this.now()),cache:{storage:"memory_only",dialogTtlMs:DIALOG_TTL_MS,dialogHits:this.dialogCacheHits,dialogMisses:this.dialogCacheMisses,groupRows:this.messageCache.status(),historySnapshots:this.historyCache.status(),senderNames:this.nameCache.status()},rpcGapMs:this.rpcGapMs,rpcLimiter:this.limiter.status(),rpcCounts:structuredClone(this.rpcCounts)};}
 retryDeadline(){return Math.max(this.nextAttemptAt,this.rateLimit?.until??0);}
 canAttempt(){return !this.reloginRequired&&!this.rateLimit?.manualHold&&this.now()>=this.retryDeadline()&&this.limiter.retryAt()<=this.now();}
 checkConnection(){requireThat(!this.reloginRequired,"BALE_RELOGIN_REQUIRED");requireThat(this.now()>=this.retryDeadline(),"BALE_RECONNECT_BACKOFF");requireThat(!this.rateLimit?.manualHold,"BALE_RPC_MANUAL_HOLD");}
 invalidateMessages(){this.cacheEpoch++;this.messageCache.clear();this.historyCache.clear();}
 invalidateCaches(){this.invalidateMessages();this.dialogScan=null;this.channelVerifiedUntil=new Map();this.nameCache.clear();}
 // Only the enrolled group has cached history. A well-formed message push
 // from any other peer cannot evict it or any verified dialog metadata.
 // Unknown/non-message updates may be edits, deletions or membership changes:
 // fail closed rather than assume a schema the pinned SDK has not verified.
 invalidateUpdate(update){
  const m=update?.update?.composed_update?.message;
  let peer;try{if(m&&[1,2].includes(Number(m.peer?.type)))peer={type:Number(m.peer.type),id:id(m.peer.id)};}catch{}
  if(!peer){this.invalidateCaches();return;}
  if(peer.type===2&&peer.id===this.policy.groupId)this.invalidateMessages();
 }
 pruneCaches(){this.messageCache.prune();this.historyCache.prune();this.nameCache.prune();if(this.dialogScan&&this.dialogScan.expires<=this.now()){this.dialogScan=null;this.channelVerifiedUntil=new Map();}}
 resumeRateLimit(){requireThat(!this.reloginRequired,"BALE_RELOGIN_REQUIRED");requireThat(this.now()>=this.retryDeadline(),"BALE_RECONNECT_BACKOFF");if(this.rateLimit?.manualHold){this.rateLimit={...this.rateLimit,manualHold:false};this.persistRateLimit(this.rateLimit);}return this.connectionStatus();}
 countRpc(method,field){const key=safeMethod(method)??"unknown";const row=this.rpcCounts[key]??(this.rpcCounts[key]={attempted:0,succeeded:0,failed:0});row[field]++;}

 recordFailure(kind,method=null,error=null){
  this.invalidateCaches();
  this.failures=Math.min(30,this.failures+1);
  this.nextAttemptAt=this.now()+Math.min(300000,5000*2**Math.min(6,this.failures-1));
  this.lastFailure={kind,method:safeMethod(method),rpcCode:safeRpcCode(error),at:new Date(this.now()).toISOString()};
  if(kind==="rate_limit"){this.rateLimit=recordRateLimit(this.rateLimit,this.now(),method,error);this.persistRateLimit(this.rateLimit);}
  if(kind==="authentication"){this.reloginRequired=true;this.verified=false;}
 }
 failureKind(e){
  const msg=String(e?.message??"");
  if(isRateLimited(e))return "rate_limit";
  if(e?.name==="AuthenticationError"||/^(?:unauthenticated|unauthorized|authentication required|invalid access token|access token expired|invalid token|token expired|session expired|session revoked|invalid session)(?:[.!: ]|$)/i.test(msg))return "authentication";
  if(e?.name==="BaleRpcError")return "rpc_rejected";
  if(/timed out|timeout/i.test(msg)||e?.code==="CONNECTION_TIMEOUT")return "timeout";
  return "transport";
 }
 async open(){
  requireOwner(this.session,this.policy);this.checkConnection();
  if(this.ready&&this.ws)return;
  if(this.opening)return this.opening;
  const work=this.connectTransport();this.opening=work;
  try{return await work;}finally{if(this.opening===work)this.opening=null;}
 }
 async connectTransport(){
  await this.close();
  const ws=new this.WS(this.session.token,{timeoutSeconds:15});
  this.ws=ws;
  ws.on("update",update=>{if(this.ws!==ws)return;this.invalidateUpdate(update);if(this.onUpdate)try{this.onUpdate(update);}catch{}});
  const disconnected=e=>{if(this.ws!==ws)return;const wasReady=this.ready;this.ready=false;this.verified=false;if(wasReady){const kind=this.failureKind(e);this.recordFailure(kind,null,e);if(kind==="rate_limit"||kind==="authentication")void this.close();}};
  ws.on("error",disconnected);ws.on("close",()=>disconnected());
  try{await timeout(ws.start(),20000);requireThat(this.ws===ws,"BALE_CONNECTION_FAILED");this.ready=true;}
  catch(e){this.recordFailure(this.failureKind(e),null,e);await this.close();throw new SafeError(this.reloginRequired?"BALE_RELOGIN_REQUIRED":"BALE_CONNECTION_FAILED");}
 }
 async close(){this.invalidateCaches();const ws=this.ws;this.ws=null;this.ready=false;this.verified=false;if(ws)await timeout(ws.stop(),1500).catch(()=>{});}
 rpc(service,method,request,response,payload){
  const span=this.trace?.rpcStart(method);
  return this.limiter.run(()=>{this.trace?.span(span,"startedAt");return this.rpcOnce(service,method,request,response,payload,span);},code=>new SafeError(code)).then(result=>{this.trace?.spanEnd(span,"ok");return result;},e=>{this.trace?.spanEnd(span,e?.code??"rpc_error");throw e;});
 }
 async rpcOnce(service,method,request,response,payload,span=null){
  this.checkConnection();this.limiter.check(code=>new SafeError(code));
  await this.open();const ws=this.ws;
  await this.limiter.beforeAttempt(()=>this.checkConnection(),code=>new SafeError(code));
  requireThat(this.ws===ws&&this.ready,"BALE_CONNECTION_FAILED");this.limiter.markAttempt();
  if(!/^(?:Load|Get)/.test(method))this.invalidateCaches();
  this.countRpc(method,"attempted");this.trace?.span(span,"wireStartedAt");
  try{
   const result=await ws.request(service,method,"request."+request,payload,"response."+response);
   this.trace?.span(span,"wireFinishedAt");requireThat(this.ws===ws&&this.ready,"BALE_CONNECTION_FAILED");
   this.countRpc(method,"succeeded");this.lastSuccessAt=this.now();this.failures=0;this.nextAttemptAt=0;this.lastFailure=null;
   return result;
  }catch(e){
   this.trace?.span(span,"wireFinishedAt");this.countRpc(method,"failed");const kind=this.failureKind(e);
   // A rejected application RPC is not proof that the socket is dead.
   // Preserve it for ordinary RPC rejection; close on rate-limit/auth/transport failures.
   if(!(kind==="rate_limit"&&this.rateLimit?.until>this.now())&&(this.ready||this.nextAttemptAt<=this.now()||kind==="authentication"||kind==="rate_limit"))this.recordFailure(kind,method,e);
   if(method==="LoadDialogs")this.verified=false;
   if(kind==="rate_limit"||kind==="authentication"||kind==="timeout"||kind==="transport"||!this.ready)await this.close();
   throw new SafeError(this.reloginRequired?"BALE_RELOGIN_REQUIRED":"BALE_RPC_FAILED_"+method.toUpperCase());
  }
 }
 async groups(targetId=null,resolveTitles=false,kind="group"){
  const groups=new Map();let before=Date.now();
  for(let page=0;page<12;page++){
   const r=await this.rpc(messaging,"LoadDialogs","LoadDialogs","LoadDialogs",{min_date:before,limit:40,exclude_pinned_dialogs:page>0});
   for(const g of (kind==="private"?privateCandidates(r,this.policy.owner):groupCandidates(r,kind)))groups.set(g.id,g);
   if(targetId&&groups.has(targetId))break;
   const ds=Array.isArray(r.dialogs)?r.dialogs:[];
   if(!ds.length)break;
   const dates=ds.map(d=>Number(d.sort_date)).filter(n=>Number.isSafeInteger(n)&&n>0);
   if(!dates.length)break;const next=Math.min(...dates);if(next>=before)break;before=next;
  }
  const list=[...groups.values()];
  if(resolveTitles){for(let i=0;i<Math.min(list.length,480);i+=40){const batch=list.slice(i,i+40);try{const result=await this.rpc("bale.groups.v1.Groups","LoadGroups","NativeLoadGroups","NativeLoadGroups",{peers:batch.map(g=>({group_id:Number(g.id),access_hash:g.accessHash}))});const labels=new Map((result.groups??[]).map(g=>[String(g.id),g]));for(const g of batch){const label=labels.get(g.id);if(typeof label?.title==="string"&&label.title.trim())g.title=label.title.slice(0,200);}}catch{break;}}}
  return list;
 }
 // Shared, scoped discovery for background/read-only paths. Never retain raw
 // LoadDialogs responses or unapproved candidates. Continue the same pagination
 // for another approved source rather than loading the first page again.
 async approvedDialog(kind,targetId){
  this.checkConnection();if(!this.ready)this.limiter.check(code=>new SafeError(code));await this.open();
  const allowed={group:new Set([this.policy.groupId]),channel:new Set(channelList(this.policy).map(c=>c.id)),private:new Set((this.policy.privateChats??[]).map(p=>p.id))};
  requireThat(allowed[kind]?.has(targetId),"GROUP_NOT_APPROVED");
  if(!this.dialogScan||this.dialogScan.expires<=this.now()){
   this.dialogScan={expires:this.now()+DIALOG_TTL_MS,before:Date.now(),pages:0,done:false,peers:new Map()};this.channelVerifiedUntil=new Map();
  }
  const scan=this.dialogScan,key=kind+":"+targetId;
  if(scan.peers.has(key)){this.dialogCacheHits++;return scan.peers.get(key);}
  this.dialogCacheMisses++;
  while(!scan.done&&scan.pages<12){
   const result=await this.rpc(messaging,"LoadDialogs","LoadDialogs","LoadDialogs",{min_date:scan.before,limit:40,exclude_pinned_dialogs:scan.pages>0});
   requireThat(this.dialogScan===scan,"DIALOG_SCAN_INVALIDATED");
   scan.pages++;
   for(const k of ["group","channel","private"]){
    const rows=k==="private"?privateCandidates(result,this.policy.owner):groupCandidates(result,k);
    for(const g of rows)if(allowed[k].has(g.id))scan.peers.set(k+":"+g.id,g);
   }
   const dates=(Array.isArray(result.dialogs)?result.dialogs:[]).map(d=>Number(d.sort_date)).filter(n=>Number.isSafeInteger(n)&&n>0);
   const next=dates.length?Math.min(...dates):scan.before;
   if(!dates.length||next>=scan.before||scan.pages>=12)scan.done=true;else scan.before=next;
   if(scan.peers.has(key))return scan.peers.get(key);
  }
  return null;
 }
 async group(alias,{cached=false}={}){
  requireThat(alias===this.policy.alias,"GROUP_NOT_APPROVED");
  try{
   const found=cached?await this.approvedDialog("group",this.policy.groupId):requireGroup(await this.groups(this.policy.groupId),this.policy,alias);
   requireThat(found,"GROUP_NOT_FOUND_OR_NOT_VERIFIED");this.verified=true;return found;
  }catch(e){this.verified=false;this.invalidateCaches();throw e;}
 }
 async channels(){return this.groups(null,true,"channel");}
 async verifyChannel(g){
  const x=await this.rpc("bale.groups.v1.Groups","GetFullGroup","GetFullGroup","NativeGroupSummary",{peer:{group_id:Number(g.id),access_hash:g.accessHash}});
  requireThat(String(x?.full_group?.id)===g.id&&x?.full_group?.is_member?.value===true,"CHANNEL_MEMBERSHIP_UNVERIFIED");
  return g;
 }
 async channel(alias,{cached=false}={}){
  const c=channelFor(this.policy,alias);
  requireThat(c&&alias===c.alias&&c.id!==this.policy.groupId,"CHANNEL_NOT_APPROVED");
  try{
   const found=cached?await this.approvedDialog("channel",c.id):(await this.groups(c.id,false,"channel")).find(g=>g.id===c.id);
   requireThat(found,"CHANNEL_NOT_FOUND_OR_NOT_VERIFIED");
   if(cached&&(this.channelVerifiedUntil.get(c.id)??0)>this.now())return found;
   const scan=this.dialogScan;const checked=await this.verifyChannel(found);
   if(cached&&scan&&this.dialogScan===scan)this.channelVerifiedUntil.set(c.id,scan.expires);
   return checked;
  }catch(e){this.invalidateCaches();throw e;}
 }
 async privateDialogs(){return this.groups(null,false,"private");}
 async privateDialog(alias,{cached=false}={}){
  const p=(this.policy.privateChats??[]).find(x=>x.alias===alias);
  requireThat(p&&p.id!==this.policy.owner,"PRIVATE_CHAT_NOT_APPROVED");
  try{const found=cached?await this.approvedDialog("private",p.id):(await this.groups(p.id,false,"private")).find(g=>g.id===p.id&&g.peerType===1);
  requireThat(found&&found.peerType===1,"PRIVATE_DIALOG_UNVERIFIED");return found;}catch(e){this.invalidateCaches();throw e;}
 }
 peer(g){return {type:g.peerType===1?1:2,id:Number(g.id),access_hash:g.accessHash};}
 async page(g,before,limit,resolveNames=true,onlyRef=null){
  const epoch=this.cacheEpoch;
  const r=await this.rpc(messaging,"LoadHistory","LoadHistory","LoadHistory",{peer:this.peer(g),date:before,load_mode:2,limit});
  requireThat(Array.isArray(r.history)||r.history===undefined,"UNEXPECTED_HISTORY");
  const rows=r.history??[];
  const scoped=g.id===this.policy.groupId&&g.peerType!==1;
  const nameRows=onlyRef===null?rows:rows.filter(row=>{try{return refOf(row)===onlyRef;}catch{return false;}});
  const prior=scoped&&resolveNames?[...observedIds(nameRows)].flatMap(uid=>{const name=this.nameCache.get(uid);return name?[{id:Number(uid),name}]:[];}):[];
  const supplied=prior.length?{...r,users:[...prior,...(Array.isArray(r.users)?r.users:[])]}:r;
  const names=resolveNames?await resolveObservedNames(nameRows,supplied,this.rpc.bind(this)):new Map();
  if(scoped&&epoch===this.cacheEpoch&&this.canAttempt())for(const [uid,name] of names)if(!prior.some(p=>String(p.id)===uid&&p.name===name))this.nameCache.set(uid,name);
  if(g.id===this.policy.groupId&&g.peerType!==1&&epoch===this.cacheEpoch&&this.canAttempt())for(const row of rows){try{const ref=refOf(row),sender=String(row.sender_uid);this.messageCache.set(ref,{row,names:new Map(names.has(sender)?[[sender,names.get(sender)]]:[]),namesResolved:resolveNames&&(onlyRef===null||ref===onlyRef)});}catch{}}
  return {rows,names};
 }
 async history(g,limit=50,before=Date.now(),resolveNames=true){
  requireThat(Number.isInteger(limit)&&limit>=1&&limit<=200,"INVALID_LIMIT");
  let cursor=timestamp(before),nextBefore=null;const rows=new Map(),names=new Map();
  let endReason="limit";
  for(let p=0;p<16&&rows.size<limit;p++){
   const batch=await this.page(g,cursor,40,resolveNames);
   for(const [k,v] of batch.names)names.set(k,v);
   if(!batch.rows.length){endReason="empty_page";break;}
   let added=0;const dates=[];
   for(const row of batch.rows){
    try{const ref=refOf(row),date=timestamp(row.date);dates.push(date);
     if(date<=cursor&&!rows.has(ref)){rows.set(ref,row);added++;}
    }catch{}
   }
   if(!dates.length){endReason="invalid_page";break;}
   const next=Math.min(...dates);nextBefore=next;
   if(!added||next>=cursor){endReason="pagination_stalled";break;}
   cursor=next;if(p===15&&rows.size<limit)endReason="page_budget";
  }
  const selected=[...rows.values()].sort((a,b)=>Number(b.date)-Number(a.date)).slice(0,limit);
  if(selected.length===limit)nextBefore=Number(selected.at(-1).date);
  return {rows:selected,names,nextBefore,endReason,partial:true};
 }
 present(row,names){return {messageRef:refOf(row),date:new Date(timestamp(row.date)).toISOString(),senderId:observedIds([row]).values().next().value??null,senderName:names.get(String(row.sender_uid))??null,outgoing:String(row.sender_uid)===this.policy.owner,text:messageText(row),content:contentMetadata(row)};}
 async target(g,messageRef,resolveNames=true,exactNames=false){
  const r=parseRef(messageRef), batch=await this.page(g,r.date+1,40,resolveNames,exactNames?r.rid+"|"+r.date:null);
  const row=batch.rows.find(x=>{try{return refOf(x)===r.rid+"|"+r.date;}catch{return false;}});
  requireThat(row,"MESSAGE_NOT_FOUND_IN_GROUP");
  return {row,names:batch.names,ref:r};
 }
 // Only read/event paths use exact verified rows; never cache push payloads.
 async cachedTarget(g,messageRef,resolveNames=true){
  this.checkConnection();
  if(g.id===this.policy.groupId&&g.peerType!==1&&this.ready){
   const ref=parseRef(messageRef),key=ref.rid+"|"+ref.date,hit=this.messageCache.get(key);
   if(hit&&(!resolveNames||hit.namesResolved))return {row:hit.row,names:hit.names,ref};
  }
  return this.target(g,messageRef,resolveNames,true);
 }
 async cachedHistory(g,limit,before=null,{fresh=false}={}){
  this.checkConnection();requireThat(g.id===this.policy.groupId&&g.peerType!==1,"GROUP_NOT_APPROVED");
  const key=JSON.stringify([limit,before]);const hit=!fresh&&this.ready?this.historyCache.get(key):null;
  if(hit)return {...hit.value,cache:{source:"memory",asOf:hit.asOf,maxAgeMs:MESSAGE_TTL_MS}};
  const epoch=this.cacheEpoch;const value=await this.history(g,limit,before??Date.now());const asOf=new Date(this.now()).toISOString();
  if(epoch===this.cacheEpoch&&this.canAttempt())this.historyCache.set(key,{value,asOf});
  return {...value,cache:{source:"live",asOf,maxAgeMs:MESSAGE_TTL_MS}};
 }
 async details(g,messageRef){
  const recent=await this.history(g,200);
  let t;
  if(messageRef==="latest_outgoing"){
   const row=recent.rows.find(r=>String(r.sender_uid)===this.policy.owner);
   requireThat(row,"MESSAGE_NOT_FOUND_IN_GROUP");
   t={row,names:recent.names,ref:parseRef(refOf(row))};
  }else t=await this.target(g,messageRef);
  const names=new Map([...recent.names,...t.names]);
  const knownReactors=(t.row.reactions??[]).flatMap(r=>r.users??[]).slice(0,200);
  const missing=knownReactors.filter(uid=>!names.has(String(uid)));
  if(missing.length){for(const [k,v] of await resolveObservedNames([],{users:[]},this.rpc.bind(this),missing))names.set(k,v);}
  const reactions=Array.isArray(t.row.reactions)?t.row.reactions.map(r=>({
   code:r.code??null,count:r.cardinality?.value===undefined?null:String(r.cardinality.value),
   knownReactors:(r.users??[]).map(uid=>({name:names.get(String(uid))??null,isSelf:String(uid)===this.policy.owner})),complete:false
  })):null;
  let views=null;
  try{
   const x=await this.rpc(abacus,"GetMessagesViews","GetMessageViews","GetMessageViews",{peer:this.peer(g),mids:[{rid:t.ref.rid,date:t.ref.date}],increment:false});
   const v=x.containers?.find(c=>String(c.mid?.rid)===t.ref.rid&&Number(c.mid?.date)===t.ref.date)?.views?.value;
   if(v!==undefined&&/^\d+$/.test(String(v)))views=String(v);
  }catch{}
  return {message:this.present(t.row,names),...(t.row.message?.document_message?{imageEligibility:imageEligibility(t.row)}:{}),reactions,viewCount:views,readerIdentities:null,replies:recent.rows.filter(row=>exactQuote(row,t.ref,g.id)).map(row=>this.present(row,names)),replyCoverage:"latest up to 200 messages; partial"};
 }
 async groupMembers(g,limit=100,moderation=false,neededRoles=null){
  requireThat(g.id===this.policy.groupId,"GROUP_NOT_APPROVED");
  requireThat(Number.isInteger(limit)&&limit>=1&&limit<=(neededRoles?1000:200),"INVALID_LIMIT");
  const members=new Map(),cursors=new Set();let cursor=null,partial=true,endReason="page_budget",pages=0,invalidRecords=0;
  for(let page=0;page<(neededRoles?24:8)&&members.size<limit;page++){
   const take=Math.min(50,limit-members.size);
   const payload={group:{group_id:Number(g.id),access_hash:g.accessHash},limit:take,...(cursor===null?{}:{next:{value:cursor}})};
   let r;try{r=await this.rpc("bale.groups.v1.Groups","LoadMembers","LoadMembers","LoadMembers",payload);}
   catch(e){if(!pages)throw e;endReason="member_page_failed";break;}
   pages++;
   requireThat(r&&typeof r==="object"&&(r.members===undefined||Array.isArray(r.members)),"UNEXPECTED_MEMBERS");
   let truncated=false;
   for(const row of r.members??[]){let uid;try{uid=id(row.uid);}catch{invalidRecords++;continue;}
    if(members.has(uid))continue;
    if(members.size>=limit){truncated=true;break;}
    const member={userId:uid};
    if(moderation){
     // An explicit empty protobuf BoolValue encodes false. A missing
     // wrapper leaves the role unknown and cannot authorize removal.
     member.isAdmin=typeof row.is_admin?.value==="boolean"?row.is_admin.value:
      (row.is_admin&&typeof row.is_admin==="object"&&!Array.isArray(row.is_admin)&&Object.keys(row.is_admin).length===0?false:null);
     member.canKick=typeof row.permissions?.kick_user==="boolean"?row.permissions.kick_user:null;
     if(uid===this.policy.owner){
      if(typeof row.permissions?.delete_message==="boolean")member.canDelete=row.permissions.delete_message;
      if(typeof row.permissions?.pin_message==="boolean")member.canPin=row.permissions.pin_message;
     }
    }
    members.set(uid,member);
   }
   if(truncated){endReason="limit";break;}
   if(neededRoles&&[...neededRoles].every(uid=>members.has(uid))){endReason="roles_observed";break;}
   const next=r.next;
   if(next===undefined||next===null||next.length===0){partial=invalidRecords>0;endReason=partial?"invalid_member_record":"end_of_list";break;}
   if(members.size>=limit){endReason="limit";break;}
   // Pinned SDK decodes bytes as Buffer and accepts a string cursor.
   let value;try{if(!(next instanceof Uint8Array)||next.length>1024)throw Error();value=new TextDecoder("utf-8",{fatal:true}).decode(next);if(!value||!Buffer.from(value,"utf8").equals(Buffer.from(next)))throw Error();}catch{endReason="unsupported_cursor";break;}
   if(cursors.has(value)){endReason="pagination_stalled";break;}
   cursors.add(value);cursor=value;
  }
  const names=neededRoles?new Map():await resolveObservedNames([],{},this.rpc.bind(this),[...members.keys()]);
  return {members:[...members.values()].map(m=>({...m,displayName:names.get(m.userId)??null})),returned:members.size,partial,endReason,pages,invalidRecords,source:"group_member_list"};
 }
 // Only for a missing exact UID in an already-authorized partial roster.
 async lookupMissingMember(g,userId){
  requireThat(g.id===this.policy.groupId,"GROUP_NOT_APPROVED");
  const uid=id(userId),matches=[];
  const collect=(rows,source)=>{
   if(!Array.isArray(rows)||rows.length>1000)return;
   for(const row of rows){
    if(String(row?.uid)!==uid)continue;
    const w=row.is_admin;
    const isAdmin=typeof w?.value==="boolean"?w.value:(w&&typeof w==="object"&&!Array.isArray(w)&&Object.keys(w).length===0?false:null);
    matches.push({userId:uid,displayName:null,isAdmin,source});
   }
  };
  const group={group_id:Number(g.id),access_hash:g.accessHash};
  try{
   const x=await this.rpc("bale.groups.v1.Groups","LoadMembers","LoadMembers","LoadMembers",{group,limit:50,condition:{query:uid}});
   collect(x?.members,"member_query");
  }catch{}
  try{
   const x=await this.rpc("bale.groups.v1.Groups","GetFullGroup","GetFullGroup","NativeGroupMemberLookup",{peer:group});
   const f=x?.full_group;
   if(f&&String(f.id)===g.id&&f.is_member?.value!==false){
    if(String(f.owner_uid)===uid)matches.push({userId:uid,displayName:null,isAdmin:true,source:"full_group_owner"});
    collect(f.members,"full_group_members");
   }
  }catch{}
  // Any explicitly observed admin wins; ambiguous roles never authorize a kick.
  if(matches.some(m=>m.isAdmin===true))return matches.find(m=>m.isAdmin===true);
  if(matches.some(m=>m.isAdmin===null))return matches.find(m=>m.isAdmin===null);
  const target=matches.find(m=>m.isAdmin===false);
  if(!target)return null;
  try{const names=await resolveObservedNames([],{users:[]},this.rpc.bind(this),[uid]);target.displayName=names.get(uid)??null;}catch{}
  return target;
 }
 async removalTarget(g,userId){
  requireThat(g.id===this.policy.groupId,"GROUP_NOT_APPROVED");
  const uid=id(userId);requireThat(uid!==this.policy.owner,"CANNOT_REMOVE_SELF");
  const roster=await this.groupMembers(g,200,true);
  const self=roster.members.find(m=>m.userId===this.policy.owner);
  requireThat(self&&(self.canKick===true||(self.isAdmin===true&&self.canKick!==false)),"KICK_PERMISSION_UNVERIFIED");
  const target=roster.members.find(m=>m.userId===uid)??(roster.partial&&roster.invalidRecords>0?await this.lookupMissingMember(g,uid):null);
  requireThat(target,"MEMBER_NOT_VERIFIED");
  requireThat(target.isAdmin===true||target.isAdmin===false,"MEMBER_ROLE_UNVERIFIED");
  requireThat(target.isAdmin===false,"PROTECTED_ADMIN_TARGET");
  return {userId:uid,displayName:target.displayName??null,isAdmin:target.isAdmin??null,...(target.source?{source:target.source}:{})};
 }
 async removeMember(g,userId,authorize=()=>{}){
  const target=await this.removalTarget(g,userId);
  authorize();
  const rid=(randomBytes(8).readBigUInt64BE()&((1n<<63n)-1n)||1n).toString();
  let stage="kick_rpc";
  try{
   await this.rpc("bale.groups.v1.Groups","KickUser","KickUser","DefaultResponse",{group_peer:{group_id:Number(g.id),access_hash:g.accessHash},user:{uid:Number(target.userId),access_hash:"1"},rid,optimizations:[]});
   stage="roster_verification";
   const roster=await this.groupMembers(g,200);
   if(roster.members.some(m=>m.userId===target.userId)||(roster.partial&&target.source&&await this.lookupMissingMember(g,target.userId)))return {status:"delivery_unknown",userId:target.userId,diagnostics:{stage,error:"MEMBER_STILL_OBSERVED"}};
   return {status:roster.partial?"removal_acknowledged":"removal_verified",userId:target.userId,verification:roster.partial?"absent_from_partial_roster":"absent_from_returned_complete_roster"};
  }catch(e){return {status:"delivery_unknown",userId:target.userId,diagnostics:{stage,error:e instanceof SafeError?e.code:"UNCLASSIFIED_NATIVE_ERROR"}};}
 }
 async groupInfo(g){
  // The dialog allowlist remains the source of authorization. Never accept
  // a caller-supplied group id or access hash.
  requireThat(g.id===this.policy.groupId,"GROUP_NOT_APPROVED");
  const service="bale.groups.v1.Groups", attempts=[];
  const base={title:g.title??null,about:null,memberCount:null,availableReactions:g.availableReactions?.length?g.availableReactions:null,canSend:g.canSend??null};
  const text=(v,max)=>typeof v==="string"?v.slice(0,max):null;
  const count=v=>Number.isSafeInteger(v)&&v>=0?v:null;
  const peers=[g.accessHash];
  // The pinned SDK uses sentinel 1 when no usable hash is available.
  // Limit any read-only fallback to the same already-authorized group.
  if(g.accessHash!=="1")peers.push("1");
  for(const access_hash of peers){
   let x;
   try{x=await this.rpc(service,"GetFullGroup","GetFullGroup","NativeGroupSummary",{peer:{group_id:Number(g.id),access_hash}});}
   catch{attempts.push("GET_FULL_GROUP_RPC_FAILED");continue;}
   const f=x?.full_group;
   if(!f){attempts.push("FULL_GROUP_MISSING");continue;}
   requireThat(String(f.id)===g.id&&f.is_member?.value!==false,"GROUP_METADATA_UNVERIFIED");
   return {...base,title:text(f.title,200)??base.title,about:text(f.about?.value,1000),memberCount:count(f.members_count?.value),availableReactions:Array.isArray(f.available_reactions)?f.available_reactions.filter(x=>typeof x==="string").slice(0,50):base.availableReactions,source:"full_group",partial:false,diagnostics:attempts};
  }
  for(const access_hash of peers){
   let x;
   try{x=await this.rpc(service,"LoadGroups","NativeLoadGroups","NativeBasicGroupSummary",{peers:[{group_id:Number(g.id),access_hash}]});}
   catch{attempts.push("LOAD_GROUPS_RPC_FAILED");continue;}
   const found=(Array.isArray(x?.groups)?x.groups:[]).find(f=>String(f.id)===g.id);
   if(!found){attempts.push("BASIC_GROUP_MISSING");continue;}
   requireThat(found.is_member?.value!==false,"GROUP_METADATA_UNVERIFIED");
   return {...base,title:text(found.title,200)??base.title,memberCount:count(found.members_count?.value),availableReactions:Array.isArray(found.available_reactions)?found.available_reactions.filter(x=>typeof x==="string").slice(0,50):base.availableReactions,canSend:found.can_send_message?.value??base.canSend,source:"basic_group",partial:true,diagnostics:attempts};
  }
  return {...base,source:"approved_dialog",partial:true,diagnostics:attempts};
 }
 async pinned(g,limit){
  const result=await this.rpc(messaging,"LoadPinnedMessages","LoadPinnedMessages","LoadPinnedMessages",{peer:this.peer(g)});
  const rows=(result.pinned_messages??[]).filter(row=>{try{refOf(row);return true;}catch{return false;}}).slice(0,limit);
  const names=await resolveObservedNames(rows,result,this.rpc.bind(this));
  return {messages:rows.map(r=>this.present(r,names)),partial:true};
 }
 async search(g,query,limit,before){
  const h=await this.history(g,limit,before);
  return {scanned:h.rows.length,messages:searchRows(h.rows,query).map(r=>this.present(r,h.names)),nextBefore:h.nextBefore,partial:true};
 }
 async activity(g,limit,before){
  const h=await this.history(g,limit,before);
  return {...activity(h.rows,h.names,this.policy.owner),nextBefore:h.nextBefore};
 }
 async pollDetails(g,messageRef){
  const t=await this.target(g,messageRef);
  const p=t.row.message?.poll_message;requireThat(p,"NOT_A_POLL");
  const pollId=exactPollId(p);
  let full,readStatus="unavailable",error=null;
  try{const x=await this.rpc("bale.poll.v1.Poll","GetFullPollResult","NativePollById","NativeFullPollResult",{poll_id:pollId});full=x.full_poll_result;readStatus=Array.isArray(full)&&full.length?"aggregate_returned":"empty_or_omitted";}
  catch(e){readStatus="rpc_failed";error=e instanceof SafeError?e.code:"UNCLASSIFIED_NATIVE_ERROR";}
  return {messageRef,...aggregateResult(p,full),diagnostics:{resultEnvelopePresent:!!p.result,topLevelIdPresent:!!p.poll_id,nestedIdPresent:!!p.result?.poll_id,aggregateReadStatus:readStatus,error}};
 }
 async preparePoll(g,a){
  requireThat(g.canSend!==false,"GROUP_SEND_PERMISSION_DENIED");
  if(a.kind==="create")return null;
  const t=await this.target(g,a.messageRef);
  pollTarget(t.row,a,this.policy.owner);
  return this.present(t.row,t.names);
 }
 async executePoll(g,a){
  requireThat(g.canSend!==false,"GROUP_SEND_PERMISSION_DENIED");
  let t,info;if(a.kind!=="create"){t=await this.target(g,a.messageRef);info=pollTarget(t.row,a,this.policy.owner);}
  const service="bale.poll.v1.Poll";
  try{
   if(a.kind==="create")return await this.publishPoll(g,a);
   if(a.kind==="vote"){
    await this.rpc(service,"Vote","NativeVote","NativeVote",{poll_id:info.pollId,is_retract:0,vote_at:Date.now(),option_ids:a.optionIds});
    return {status:"vote_rpc_acknowledged",verified:false};
   }
   await this.rpc(service,"ClosePoll","NativePollById","DefaultResponse",{poll_id:info.pollId});
   return {status:"close_rpc_acknowledged",verified:false};
  }catch{return {status:"delivery_unknown",note:"Do not retry; inspect the approved group in Bale."};}
 }
 async publishPoll(g,a){
  requireThat(g.id===this.policy.groupId,"GROUP_NOT_APPROVED");
  requireThat(g.canSend!==false,"GROUP_SEND_PERMISSION_DENIED");
  const peer=this.peer(g);
  const rid=(randomBytes(8).readBigUInt64BE()&((1n<<63n)-1n)||1n).toString();
  let stage="create_rpc",pollId=null,failure=null;
  try{
   const x=await this.rpc("bale.poll.v1.Poll","CreatePoll","NativeCreatePoll","NativeCreatePoll",createPayload(a,peer,Date.now()));
   pollId=long(x.poll_id);requireThat(pollId!=="0","POLL_ID_UNAVAILABLE");
   stage="send_rpc";
   await this.rpc(messaging,"SendMessage","SendMessage","DefaultResponse",pollMessagePayload(a,peer,rid,pollId));
   stage="history_verification";
   for(const wait of [0,500,1500]){
    if(wait)await sleep(wait);
    const batch=await this.page(g,Date.now(),40,false);
    const row=batch.rows.find(row=>verifiedPollMessage(row,{rid,owner:this.policy.owner,action:a,pollId}));
    if(row)return {status:"poll_sent_verified",pollId,messageRef:refOf(row),visibleInGroup:true,wireModeVerified:true,note:"Poll message and requested wire fields verified in group history; initial result envelope supplied. Client voting and mode semantics still require live confirmation."};
   }
  }catch(e){failure=e instanceof SafeError?e.code:"UNCLASSIFIED_NATIVE_ERROR";}
  return {status:"delivery_unknown",pollId,visibleInGroup:null,diagnostics:{stage,error:failure},note:"Do not retry; inspect the approved group. Poll registration may already have succeeded."};
 }
 async ownDeleteTarget(g,messageRef){
  requireThat(g.id===this.policy.groupId,"GROUP_NOT_APPROVED");
  const t=await this.target(g,messageRef,false);
  requireThat(id(t.row.sender_uid)===this.policy.owner,"DELETE_OWN_MESSAGES_ONLY");
  return t;
 }
 async deleteOwn(g,messageRef,authorize=()=>{}){
  const t=await this.ownDeleteTarget(g,messageRef);
  // Persist the attempt only after the exact target and ownership are rechecked.
  authorize(t.row);
  return this.deleteChecked(g,t);
 }
 async deleteChecked(g,t){
  requireThat(g.id===this.policy.groupId,"GROUP_NOT_APPROVED");
  const messageRef=refOf(t.row);
  requireThat(messageRef===t.ref.rid+"|"+t.ref.date,"MESSAGE_REFERENCE_MISMATCH");
  let stage="delete_rpc";
  try{
   await this.rpc(messaging,"DeleteMessage","DeleteMessage","DefaultResponse",{peer:this.peer(g),rids:[t.ref.rid],dates:{dates:[t.ref.date]},just_mine:{value:0}});
   stage="history_check";
   const h=await this.page(g,t.ref.date+1,40,false);
   if(!h.rows.some(row=>refOf(row)===messageRef))return {status:"delete_acknowledged",messageRef,verification:"not_observed_in_bounded_history"};
   return {status:"delivery_unknown",messageRef,diagnostics:{stage,error:"DELETE_STILL_OBSERVED"}};
  }catch(e){return {status:"delivery_unknown",messageRef,diagnostics:{stage,error:e instanceof SafeError?e.code:"UNCLASSIFIED_NATIVE_ERROR"}};}
 }
 async send(g,text,reply,mentions=[]){
  const rid=(randomBytes(8).readBigUInt64BE()&((1n<<63n)-1n)||1n).toString();
  requireThat(g.canSend!==false,"GROUP_SEND_PERMISSION_DENIED");
  const peer=this.peer(g);
  const payload={peer,ex_peer:peer,rid,message:{text_message:{text,mentions}}};
  if(reply){payload.reply_to={peer,rid:reply.rid,date:{value:reply.date}};if(reply.seq!==undefined)payload.reply_to.seq={value:reply.seq};}
  let stage="send_rpc",failure=null;
  try{
   await this.rpc(messaging,"SendMessage","SendMessage","DefaultResponse",payload);
   stage="history_verification";
   for(const wait of [0,500,1500]){
    if(wait)await sleep(wait);
    const batch=await this.page(g,Date.now(),40,false);
    const row=verifiedSend(batch.rows,{rid,owner:this.policy.owner,text,reply,groupId:g.id});
    if(row)return {sent:true,status:"sent_verified",messageRef:refOf(row),...(mentions.length?{mentionCount:mentions.length,mentionsVerified:mentionMatches(row,mentions),notificationDeliveryVerified:false}: {})};
   }
  }catch(e){failure=e instanceof SafeError?e.code:"UNCLASSIFIED_NATIVE_ERROR";}
  return {sent:null,status:"delivery_unknown",diagnostics:{stage,error:failure},note:"Do not retry; inspect group history."};
 }
 async react(g,target,code){
  try{
   await this.rpc(abacus,"MessageSetReaction","MessageSetReaction","MessageSetReaction",{peer:this.peer(g),rid:target.ref.rid,date:target.ref.date,code});
   const checked=await this.target(g,refOf(target.row));
   if(verifiedReaction(checked.row,this.policy.owner,code))return {status:"reaction_verified",reacted:true};
  }catch{}
  return {status:"delivery_unknown",reacted:null,note:"Do not retry; inspect message details."};
 }
}
