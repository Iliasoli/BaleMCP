import {createHash} from "node:crypto";
import {requireThat,id,refOf,parseRef,messageText,textValue} from "./policy.mjs";
import {contentMetadata,searchRows} from "./enrichment.mjs";

export const contentKinds=["text","photo","video","voice","audio","gif","file","sticker","animated_sticker","long_text","poll","unknown"];
export const operations=["pin","unpin","delete","edit"];
const messaging="bale.messaging.v2.Messaging";

// Keep the snapshot private. A changed author, reference or decoded payload
// invalidates approval, even when the displayed preview was abbreviated.
export function snapshot(row){
 return createHash("sha256").update(JSON.stringify([refOf(row),id(row.sender_uid),row.message])).digest("hex");
}

export function canonicalChange(input){
 requireThat(input&&operations.includes(input.kind)&&typeof input.messageRef==="string","INVALID_MESSAGE_CHANGE");
 const {kind,messageRef}=input;
 requireThat(Object.keys(input).length===(kind==="edit"?3:2),"INVALID_MESSAGE_CHANGE");
 const {rid,date}=parseRef(messageRef);
 requireThat(rid+"|"+date===messageRef,"INVALID_MESSAGE_REF");
 return {kind,messageRef,...(kind==="edit"?{text:textValue(input.text)}:{})};
}

export async function reviewChange(backend,g,action){
 action=canonicalChange(action);
 const {policy}=backend;
 requireThat(g.id===policy.groupId,"GROUP_NOT_APPROVED");
 const {kind,messageRef}=action;
 requireThat(policy.send&&policy.messageTools,"MESSAGE_TOOLS_NOT_ENABLED");
 if(kind!=="edit")requireThat(policy.moderation,"MODERATION_NOT_ENABLED");
 const t=await backend.target(g,messageRef);
 requireThat(refOf(t.row)===messageRef,"MESSAGE_NOT_FOUND_IN_GROUP");
 const sender=id(t.row.sender_uid);
 if(kind==="edit"){
  requireThat(sender===policy.owner&&g.canSend!==false,"EDIT_OWN_MESSAGES_ONLY");
  requireThat(messageText(t.row)!==null&&!t.row.message.text_message.mentions?.length,"PLAIN_TEXT_ONLY");
  requireThat(messageText(t.row)!==action.text,"MESSAGE_UNCHANGED");
 }else{
  const {members}=await backend.groupMembers(g,200,true);
  const self=members.find(m=>m.userId===policy.owner);
  const right=kind==="delete"?"canDelete":"canPin";
  requireThat(self?.[right]===true,"MODERATION_PERMISSION_UNVERIFIED");
  if(kind==="delete"){
   requireThat(sender!==policy.owner,"USE_OWN_DELETE_QUEUE");
   requireThat(members.find(m=>m.userId===sender)?.isAdmin===false,"TARGET_ROLE_UNVERIFIED_OR_ADMIN");
  }
 }
 return t;
}

export async function executeChange(backend,g,action,authorize){
 const t=await reviewChange(backend,g,action);
 const {kind,messageRef}=action;
 const {rid,date}=t.ref,peer=backend.peer(g);
 authorize(snapshot(t.row));
 if(kind==="delete")return backend.deleteChecked(g,t);
 let stage="message_rpc";
 try{
  if(kind==="edit"){
   await backend.rpc(messaging,"UpdateMessage","UpdateMessage","DefaultResponse",
    {peer,rid,updated_message:{text_message:{text:action.text}}});
   stage="history_verification";
   const after=await backend.target(g,messageRef,false);
   requireThat(refOf(after.row)===messageRef&&id(after.row.sender_uid)===backend.policy.owner&&messageText(after.row)===action.text,"EDIT_NOT_OBSERVED");
   return {status:"edit_verified",messageRef};
  }
  if(kind==="pin"){
   await backend.rpc(messaging,"PinMessage","PinMessages","DefaultResponse",{peer,message_id:{rid,date},just_mine:false});
  }else{
   await backend.rpc(messaging,"UnPinMessages","UnPinMessages","DefaultResponse",{peer,message_ids:[{rid,date}],all:false});
  }
  stage="pinned_verification";
  const pins=await backend.pinned(g,200);
  const observed=pins.messages.some(m=>m.messageRef===messageRef);
  requireThat(observed===(kind==="pin"),"PIN_STATE_UNCONFIRMED");
  return {status:observed?"pin_verified":"unpin_acknowledged",messageRef,partial:pins.partial};
 }catch{
  return {status:"delivery_unknown",messageRef,diagnostics:{stage}};
 }
}

// Adjacent references often share a history page. Preserve approval order
// while loading each matching window only once.
export async function previewDeletes(backend,g,items){
 requireThat(g.id===backend.policy.groupId,"GROUP_NOT_APPROVED");
 const refs=items.filter(i=>i.kind==="delete").map(i=>i.messageRef);
 const needed=new Set(refs),found=new Map();
 for(const ref of [...refs].sort((a,b)=>parseRef(b).date-parseRef(a).date)){
  if(found.has(ref))continue;
  const {rows,names}=await backend.page(g,parseRef(ref).date+1,40);
  for(const row of rows){
   const key=refOf(row);
   if(!needed.has(key))continue;
   requireThat(id(row.sender_uid)===backend.policy.owner,"DELETE_OWN_MESSAGES_ONLY");
   found.set(key,{preview:backend.present(row,names),digest:snapshot(row)});
  }
  requireThat(found.has(ref),"MESSAGE_NOT_FOUND_IN_GROUP");
 }
 return {targets:refs.map(r=>found.get(r).preview),digests:new Map(refs.map(r=>[r,found.get(r).digest]))};
}

export async function filterHistory(backend,g,a){
 const {senderId,kind,query,after,before=Date.now(),limit=100}=a;
 if(senderId!==undefined)id(senderId);
 if(kind!==undefined)requireThat(contentKinds.includes(kind),"INVALID_CONTENT_KIND");
 if(after!==undefined)requireThat(after<before,"INVALID_TIME_RANGE");
 const h=await backend.history(g,limit,before);
 const rows=(query?searchRows(h.rows,query):h.rows).filter(row=>
  (!senderId||String(row.sender_uid)===senderId)&&(!kind||contentMetadata(row).kind===kind)&&(!after||Number(row.date)>after));
 return {scanned:h.rows.length,partial:true,nextBefore:h.nextBefore,endReason:h.endReason,
  messages:rows.map(r=>backend.present(r,h.names)),ownRefs:rows.filter(r=>String(r.sender_uid)===backend.policy.owner).map(refOf)};
}

export function repeatedMessages(rows,minCount){
 const groups=new Map();
 for(const row of rows){
  const text=messageText(row)?.normalize("NFKC").trim().replace(/\s+/gu," ").toLowerCase();
  if(!text)continue;
  const senderId=id(row.sender_uid),key=JSON.stringify([senderId,text]);
  if(!groups.has(key))groups.set(key,{senderId,preview:text.slice(0,160),messageRefs:[]});
  groups.get(key).messageRefs.push(refOf(row));
 }
 return [...groups.values()].filter(x=>x.messageRefs.length>=minCount).sort((a,b)=>b.messageRefs.length-a.messageRefs.length);
}
