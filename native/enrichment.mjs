import {isGifDocument} from "./gif-preview.mjs";
import {id,long,refOf,messageText,parseRef} from "./policy.mjs";
import {pollMetadata} from "./poll.mjs";
const namesFrom=(users,allowed)=>new Map((Array.isArray(users)?users:[]).filter(u=>allowed.has(String(u.id))&&typeof u.name==="string"&&u.name.trim()).map(u=>[String(u.id),u.name.slice(0,200)]));
export function observedIds(rows,extra=[]){
 const out=new Set();
 for(const v of [...rows.map(r=>r.sender_uid),...extra]){try{out.add(id(v));}catch{}}
 return out;
}
export async function resolveObservedNames(rows,response,rpc,extra=[]){
 const allowed=observedIds(rows,extra),names=namesFrom(response.users,allowed);
 const hashes=new Map();
 for(const u of response.user_peers??[]){try{if(allowed.has(id(u.uid)))hashes.set(id(u.uid),long(u.access_hash));}catch{}}
 const missing=[...allowed].filter(v=>!names.has(v)).slice(0,200);
 for(let i=0;i<missing.length;i+=40){
  const batch=missing.slice(i,i+40),wanted=new Set(batch);
  try{
   const result=await rpc("bale.users.v1.Users","LoadUsers","LoadUsers","LoadUsers",{user_peers:batch.map(uid=>({uid:Number(uid),access_hash:hashes.get(uid)??"1"}))});
   for(const [k,v] of namesFrom(result.users,wanted))names.set(k,v);
   // The upstream SDK uses 1 when a peer hash is unavailable. Some server
   // responses resolve by uid with 0 instead. Try only unresolved observed
   // senders lacking a real hash; never retry a write or enumerate contacts.
   const unresolved=batch.filter(uid=>!names.has(uid)&&(!hashes.has(uid)||hashes.get(uid)==="1"));
   if(unresolved.length){
    const retry=await rpc("bale.users.v1.Users","LoadUsers","LoadUsers","LoadUsers",{user_peers:unresolved.map(uid=>({uid:Number(uid),access_hash:"0"}))});
    for(const [k,v] of namesFrom(retry.users,new Set(unresolved)))names.set(k,v);
   }
  }catch{break;}
 }
 return names;
}
export function contentMetadata(row){
 const m=row.message??{},doc=m.document_message;
 if(typeof m.text_message?.text==="string")return {kind:"text"};
 if(doc){const ex=doc.ext??{};const kind=isGifDocument(doc)?"gif":ex.document_ex_photo?"photo":ex.document_ex_video?"video":ex.document_ex_voice?"voice":ex.document_ex_audio?"audio":ex.document_ex_gif?"gif":"file";
 return {kind,caption:typeof doc.caption?.text==="string"?doc.caption.text.slice(0,4000):null,fileName:typeof doc.name==="string"?doc.name.slice(0,200):null,mimeType:typeof doc.mime_type==="string"?doc.mime_type.slice(0,100):null,sizeBytes:Number.isSafeInteger(doc.file_size)&&doc.file_size>=0?doc.file_size:null};}
 if(m.sticker_message)return {kind:"sticker"};
 if(m.animated_sticker_message)return {kind:"animated_sticker"};
 if(m.long_text_message)return {kind:"long_text",preview:typeof m.long_text_message.text==="string"?m.long_text_message.text.slice(0,4000):null};
 if(m.poll_message)return pollMetadata(m.poll_message);
 return {kind:"unknown"};
}
export function searchRows(rows,query){const q=query.normalize("NFKC").toLowerCase();return rows.filter(r=>[messageText(r),contentMetadata(r).caption,contentMetadata(r).preview,contentMetadata(r).question].some(s=>typeof s==="string"&&s.normalize("NFKC").toLowerCase().includes(q)));}
export function activity(rows,names,owner){
 const by=new Map();let outgoing=0,text=0;const kinds={};
 for(const r of rows){const uid=String(r.sender_uid??"");if(uid===owner)outgoing++;const k=contentMetadata(r).kind;kinds[k]=(kinds[k]??0)+1;if(k==="text"||k==="long_text")text++;
 if(uid&&uid!=="0"){const x=by.get(uid)??{senderName:names.get(uid)??null,outgoing:uid===owner,count:0};x.count++;by.set(uid,x);}}
 return {messages:rows.length,outgoing,other:rows.length-outgoing,textMessages:text,contentKinds:kinds,participants:[...by.values()].sort((a,b)=>b.count-a.count),partial:true};
}
