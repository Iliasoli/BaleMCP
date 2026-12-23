import {id,refOf,parseRef,exactQuote} from "./policy.mjs";

// A call is a standalone word, not a substring of a username or another word.
const CALL=/(?:^|[^\p{L}\p{M}\p{N}\p{Pc}\u200c\u200d])(?:dot|دات)(?=$|[^\p{L}\p{M}\p{N}\p{Pc}\u200c\u200d])/iu;
export function callsDot(text){
 if(typeof text!=="string")return false;
 // Do not mistake a URL or email address for a call.
 const clean=text.replace(/(?:https?:\/\/|www\.)[^\s]+|[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/giu," ");
 return CALL.test(clean);
}
export function incomingText(row){
 const m=row?.message;
 return typeof m?.text_message?.text==="string"?m.text_message.text.slice(0,2000):typeof m?.document_message?.caption?.text==="string"?m.document_message.caption.text.slice(0,2000):"";
}
export function quotedReference(row,policy){
 try{
  const q=row?.quoted_message;
  if(!q||!policy.groupId)return null;
  const ref=parseRef(String(q.message_id?.value)+"|"+String(q.message_date));
  if(!exactQuote(row,ref,policy.groupId))return null;
  const current=parseRef(refOf(row));
  if(ref.date>current.date||refOf(row)===ref.rid+"|"+ref.date)return null;
  return ref.rid+"|"+ref.date;
 }catch{return null;}
}
export function replyTrigger(row,policy,quotedRow=null){
 if(callsDot(incomingText(row)))return "name";
 try{
  const ref=quotedReference(row,policy);
  if(ref&&quotedRow&&refOf(quotedRow)===ref&&id(quotedRow.sender_uid)===policy.owner)return "reply_to_account";
 }catch{}
 return "none";
}
export async function resolveReplyTrigger(row,policy,lookup){
 const initial=replyTrigger(row,policy);
 if(initial!=="none")return {trigger:initial,quotedRow:null};
 const ref=quotedReference(row,policy);
 if(!ref)return {trigger:"none",quotedRow:null};
 let quotedRow;
 try{quotedRow=(await lookup(ref))?.row;}
 catch(e){if(e?.code==="MESSAGE_NOT_FOUND_IN_GROUP")return {trigger:"none",quotedRow:null};throw e;}
 return {trigger:replyTrigger(row,policy,quotedRow),quotedRow};
}
