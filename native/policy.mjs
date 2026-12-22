export class SafeError extends Error {constructor(code){super(code);this.code=code;}}
export function requireThat(value,code){if(!value)throw new SafeError(code);}
export function id(value){const s=String(value??"");requireThat(/^[1-9][0-9]{0,9}$/.test(s)&&Number(s)<=2147483647,"INVALID_PEER");return s;}
export function long(value){const s=String(value??"");requireThat(/^-?[0-9]{1,19}$/.test(s)&&BigInt(s)>=-(1n<<63n)&&BigInt(s)<(1n<<63n),"INVALID_INT64");return String(BigInt(s));}
export function timestamp(value){const n=Number(value);requireThat(Number.isSafeInteger(n)&&n>0,"INVALID_DATE");return n;}
export function refOf(row){return long(row.rid)+"|"+timestamp(row.date);}
export function parseRef(ref){const parts=String(ref).split("|");requireThat(parts.length===2,"INVALID_MESSAGE_REF");return {rid:long(parts[0]),date:timestamp(parts[1])};}
export function groupType(value){return value===2||value==="2"||value==="EX_PEER_TYPE_GROUP";}
export function channelType(value){return value===3||value==="3"||value==="EX_PEER_TYPE_CHANNEL";}
export function groupCandidates(response,kind="group"){
 const typeCheck=kind==="channel"?channelType:groupType;
 const groups=new Map((response.groups??[]).map(g=>[String(g.id),g]));
 const hashes=new Map((response.group_peers??[]).map(g=>[String(g.group_id),g.access_hash]));
 const result=[];
 for(const d of response.dialogs??[]){
  const p=d.peer;if(!p||Number(p.type)!==2)continue;
  const g=groups.get(String(p.id));
  const types=[d.ex_info?.ex_peer_type,g?.ex_info?.ex_peer_type].filter(v=>v!==undefined&&v!==null);
  if(!types.length||!types.every(typeCheck))continue;
  try{
   if(g?.is_member?.value===false)continue;
   const groupId=id(p.id);
   const possible=[hashes.get(groupId),g?.access_hash,p.access_hash].filter(v=>v!==undefined&&v!==null).map(long).filter(v=>v!=="0");
   const real=[...new Set(possible.filter(v=>v!=="1"))];
   if(real.length>1||(!real.length&&!possible.length))continue;
   const accessHash=real[0]??"1";
   result.push({id:groupId,accessHash,canSend:g?.can_send_message?.value??null,title:String(g?.title??"Group "+groupId).slice(0,200),availableReactions:Array.isArray(g?.available_reactions)?g.available_reactions.filter(v=>typeof v==="string"):[]});
  }catch{}
 }
 return result;
}
// Only existing, explicitly classified personal dialogs; never search arbitrary users.
export const MAX_PRIVATE=5;
export function privateCandidates(response,owner){
 const users=new Map((response.users??[]).map(u=>[String(u.id),u]));
 const hashes=new Map((response.user_peers??[]).map(u=>[String(u.uid),u.access_hash]));
 const result=[];
 for(const d of response.dialogs??[]){
  const p=d.peer;
  if(Number(p?.type)!==1)continue;
  try{
   const uid=id(p.id),u=users.get(uid);
   if(uid===owner||u?.is_bot?.value===true||u?.is_deleted?.value===true)continue;
   const types=[d.ex_info?.ex_peer_type,u?.ex_info?.ex_peer_type].filter(v=>v!==undefined&&v!==null);
   if(!types.length||!types.every(v=>v===1||v==="1"||v==="EX_PEER_TYPE_PRIVATE"))continue;
   const possible=[hashes.get(uid),u?.access_hash,p.access_hash].filter(v=>v!==undefined&&v!==null).map(long).filter(v=>v!=="0");
   const real=[...new Set(possible.filter(v=>v!=="1"))];
   if(real.length!==1)continue;
   result.push({id:uid,accessHash:real[0],peerType:1,title:typeof u?.name==="string"&&u.name.trim()?u.name.slice(0,200):"Account "+uid});
  }catch{}
 }
 return result;
}
export function requireGroup(groups,policy,alias){
 requireThat(alias===policy.alias,"GROUP_NOT_APPROVED");
 const group=groups.find(g=>g.id===policy.groupId);
 requireThat(group,"GROUP_NOT_FOUND_OR_NOT_VERIFIED");
 return group;
}
export function requireOwner(session,policy){requireThat(id(session.owner)===id(policy.owner),"ACCOUNT_MISMATCH");}
export function textValue(s){requireThat(typeof s==="string"&&s.trim().length>0&&s.length<=1000&&!s.includes("\u0000"),"INVALID_TEXT");return s;}
// Standalone uppercase SWA at any position in the current user's request.
// Token recognition is not proof of intent or human provenance.
const swaToken=/(?<![\p{L}\p{N}\p{M}_])SWA(?![\p{L}\p{N}\p{M}_])/gu;
export function swaCommand(s){
 if(typeof s!=="string"||s.length>4000)return false;
 // Quoted examples and code are not authorization tokens.
 const unquoted=s.replace(/"[^"]*"|“[^”]*”|«[^»]*»|\x60[^\x60]*\x60/g," ");
 const matches=[...unquoted.matchAll(swaToken)];
 if(!matches.length)return false;
 const body=unquoted.replace(swaToken," ").replace(/\bcomma\b/gi," ");
 // Require some command content, not just SWA and delimiters.
 return /[\p{L}\p{N}]/u.test(body);
}
export function swaReplyCommand(s){return swaCommand(s);}
export function authorizeSwaReply(policy,command,action){
 requireThat(policy.send===true,"SEND_NOT_ENABLED");
 requireThat(policy.swa===true,"SWA_NOT_ENABLED");
 requireThat(policy.swaReplies===true,"SWA_REPLIES_NOT_ENABLED");
 requireThat(swaReplyCommand(command),"EXPLICIT_SWA_REPLY_REQUIRED");
 requireThat(action?.kind==="reply","INVALID_ACTION");
 return canonicalAction(action);
}
export function exactQuote(row,ref,groupId){
 const q=row.quoted_message;
 if(!q||String(q.quoted_peer?.id)!==String(groupId)||Number(q.quoted_peer?.type)!==2)return false;
 try{return long(q.message_id?.value)===ref.rid&&timestamp(q.message_date)===ref.date;}catch{return false;}
}
export function messageText(row){return typeof row.message?.text_message?.text==="string"?row.message.text_message.text:null;}
export function verifiedSend(rows,{rid,owner,text,reply,groupId}){
 return rows.find(row=>{try{return long(row.rid)===rid&&String(row.sender_uid)===String(owner)&&messageText(row)===text&&(!reply||exactQuote(row,reply,groupId));}catch{return false;}});
}
export function verifiedReaction(row,owner,code){return (row.reactions??[]).some(r=>r.code===code&&Array.isArray(r.users)&&r.users.some(u=>String(u)===String(owner)));}
export function canonicalAction(action){
 requireThat(action&&typeof action==="object","INVALID_ACTION");
 const p=parseRef(action.messageRef);
 const messageRef=p.rid+"|"+p.date;
 if(action.kind==="reply"){requireThat(Object.keys(action).length===3,"INVALID_ACTION");return {kind:"reply",messageRef,text:textValue(action.text)};}
 requireThat(action.kind==="reaction"&&Object.keys(action).length===3&&typeof action.code==="string"&&action.code.length>0&&action.code.length<=32&&!/[\x00-\x1f]/.test(action.code),"INVALID_ACTION");
 return {kind:"reaction",messageRef,code:action.code};
}
