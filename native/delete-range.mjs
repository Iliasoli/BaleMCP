import {createHash} from "node:crypto";
import {requireThat,id,parseRef,refOf,timestamp} from "./policy.mjs";
import {snapshot} from "./message-tools.mjs";
import {RANGE_MAX,RANGE_TTL_MS} from "./write-queue.mjs";

export function allowRange(policy){
 requireThat(policy.send&&policy.queue&&policy.moderation&&policy.messageTools&&policy.rangeDelete,
  "RANGE_DELETE_NOT_ENABLED");
}

function boundary(ref){
 const {rid,date}=parseRef(ref);
 requireThat(ref===rid+"|"+date&&date<=8640000000000000,"INVALID_RANGE_BOUNDARY");
 return date;
}

// Walk backwards with a one-millisecond overlap. Never substitute a
// nearby message for a missing boundary or silently truncate a long range.
async function collect(backend,g,afterRef,throughRef,now){
 const lower=boundary(afterRef);
 const upper=throughRef?boundary(throughRef):now;
 requireThat(lower<upper&&upper<=now,"INVALID_RANGE_ORDER");
 const seen=new Map();
 let cursor=upper+1;
 for(let page=0;page<32;page++){
  const {rows}=await backend.page(g,cursor,40,false);
  requireThat(rows.length>0,"RANGE_BOUNDARY_NOT_FOUND");
  let oldest=cursor;
  for(const row of rows){
   const date=timestamp(row.date);
   requireThat(date<=cursor,"RANGE_HISTORY_UNEXPECTED");
   oldest=Math.min(oldest,date);
   if(date<lower||date>upper)continue;
   const ref=refOf(row);
   if(date===lower)requireThat(ref===afterRef,"RANGE_START_AMBIGUOUS");
   if(throughRef&&date===upper)requireThat(ref===throughRef,"RANGE_END_AMBIGUOUS");
   const previous=seen.get(ref);
   if(previous)requireThat(snapshot(previous)===snapshot(row),"RANGE_HISTORY_CHANGED");
   seen.set(ref,row);
  }
  requireThat(seen.size-(seen.has(afterRef)?1:0)<=RANGE_MAX,"RANGE_TOO_LARGE");
  if(oldest<=lower)break;
  requireThat(oldest+1<cursor,"RANGE_PAGINATION_STALLED");
  cursor=oldest+1;
 }
 requireThat(seen.has(afterRef)&&(!throughRef||seen.has(throughRef)),"RANGE_BOUNDARY_NOT_FOUND");
 const anchor=seen.get(afterRef);
 seen.delete(afterRef);
 const targets=[...seen.values()].sort((a,b)=>Number(b.date)-Number(a.date));
 requireThat(targets.length>0,"RANGE_EMPTY");
 return {anchor,targets};
}

async function verifyRoles(backend,g,senders){
 const owner=backend.policy.owner;
 const others=new Set(senders);
 others.delete(owner);
 if(!others.size)return;
 const {members}=await backend.groupMembers(g,1000,true,new Set([owner,...others]));
 const roles=new Map(members.map(m=>[m.userId,m]));
 requireThat(roles.get(owner)?.canDelete===true,"MODERATION_PERMISSION_UNVERIFIED");
 for(const uid of others)requireThat(roles.get(uid)?.isAdmin===false,"TARGET_ROLE_UNVERIFIED_OR_ADMIN");
}

function preview(backend,row){
 const m=backend.present(row,new Map());
 return {messageRef:m.messageRef,senderId:m.senderId,date:m.date,kind:m.content.kind,
  excerpt:(m.text??m.content.question??m.content.caption??m.content.preview??"").slice(0,160)};
}

export async function prepareRange(backend,g,{afterRef,throughRef,intervalSeconds},now=Date.now()){
 allowRange(backend.policy);
 requireThat(g.id===backend.policy.groupId,"GROUP_NOT_APPROVED");
 const {anchor,targets}=await collect(backend,g,afterRef,throughRef,now);
 const senders=targets.map(r=>id(r.sender_uid));
 await verifyRoles(backend,g,senders);
 const authorCounts=Object.create(null);
 for(const uid of senders)authorCounts[uid]=(authorCounts[uid]??0)+1;
 const digests=new Map(targets.map(r=>[refOf(r),snapshot(r)]));
 const entries=targets.map(r=>preview(backend,r));
 const summary={
  afterRef,throughRef:entries[0].messageRef,count:entries.length,intervalSeconds,
  selectionId:createHash("sha256").update(JSON.stringify([...digests])).digest("hex")
 };
 return {summary,digests,entries,details:{
  preserved:preview(backend,anchor),newest:entries[0],oldest:entries.at(-1),
  authorCounts,otherMemberMessages:senders.filter(uid=>uid!==backend.policy.owner).length,
  minimumDurationSeconds:(entries.length-1)*intervalSeconds,expiresAfterStartSeconds:RANGE_TTL_MS/1000
 }};
}

export function rangePage(entries,offset=0){
 requireThat(Number.isInteger(offset)&&offset>=0&&offset<entries.length,"INVALID_RANGE_OFFSET");
 const messages=entries.slice(offset,offset+20);
 const next=offset+messages.length;
 return {offset,messages,nextOffset:next<entries.length?next:null};
}

export async function deleteRangeItem(backend,g,messageRef,digest,reserve){
 allowRange(backend.policy);
 requireThat(g.id===backend.policy.groupId,"GROUP_NOT_APPROVED");
 const t=await backend.target(g,messageRef,false);
 requireThat(refOf(t.row)===messageRef&&snapshot(t.row)===digest,"DELETE_TARGET_CHANGED");
 await verifyRoles(backend,g,[id(t.row.sender_uid)]);
 reserve(t.row);
 return backend.deleteChecked(g,t);
}
