import {requireThat,long,refOf} from "./policy.mjs";
const count=v=>Number.isSafeInteger(v)&&v>=0?v:null;
function label(v,max){requireThat(typeof v==="string"&&v.trim().length>0&&v.length<=max&&!v.includes("\u0000"),"INVALID_POLL_TEXT");return v.trim();}
export function canonicalPoll(a){
 requireThat(a&&typeof a==="object"&&!Array.isArray(a),"INVALID_POLL_ACTION");
 if(a.kind==="create"){
  requireThat(Object.keys(a).sort().join(",")==="anonymous,kind,multiple,options,question","INVALID_POLL_ACTION");
  requireThat(typeof a.anonymous==="boolean"&&typeof a.multiple==="boolean","INVALID_POLL_MODE");
  requireThat(Array.isArray(a.options)&&a.options.length>=2&&a.options.length<=10,"INVALID_POLL_OPTIONS");
  const options=a.options.map(x=>label(x,100));requireThat(new Set(options.map(x=>x.normalize("NFKC").toLowerCase())).size===options.length,"DUPLICATE_POLL_OPTIONS");
  return {kind:"create",question:label(a.question,300),options,anonymous:a.anonymous,multiple:a.multiple};
 }
 requireThat(a.kind==="vote"||a.kind==="close","INVALID_POLL_ACTION");
 requireThat(typeof a.messageRef==="string"&&/^-?\d{1,19}\|\d{1,16}$/.test(a.messageRef),"INVALID_MESSAGE_REF");
 if(a.kind==="close"){requireThat(Object.keys(a).sort().join(",")==="kind,messageRef","INVALID_POLL_ACTION");return {kind:"close",messageRef:a.messageRef};}
 requireThat(Object.keys(a).sort().join(",")==="kind,messageRef,optionIds","INVALID_POLL_ACTION");
 requireThat(Array.isArray(a.optionIds)&&a.optionIds.length>=1&&a.optionIds.length<=10&&a.optionIds.every(x=>Number.isSafeInteger(x)&&x>=0&&x<=2147483647)&&new Set(a.optionIds).size===a.optionIds.length,"INVALID_POLL_OPTIONS");
 return {kind:"vote",messageRef:a.messageRef,optionIds:[...a.optionIds].sort((a,b)=>a-b)};
}
export function pollMetadata(p){
 const options=(Array.isArray(p?.options)?p.options:[]).slice(0,20).filter(x=>Number.isSafeInteger(x.id)&&x.id>=0&&typeof x.text==="string");
 const results=new Map((p?.result?.option_results??[]).map(x=>[x.option_id,count(x.votes_count)]));
 return {kind:"poll",question:typeof p?.question==="string"?p.question.slice(0,1000):null,anonymous:typeof p?.is_anonymous==="boolean"?p.is_anonymous:null,modeCode:Number.isSafeInteger(p?.type)?p.type:null,closed:typeof p?.result?.is_closed==="boolean"?p.result.is_closed:null,votersCount:count(p?.result?.voters_count),options:options.map(x=>({id:x.id,text:x.text.slice(0,200),votes:results.get(x.id)??null})),countsMayBeStale:true};
}
export function exactPollId(p){
 const ids=[p?.poll_id,p?.result?.poll_id].filter(v=>v!==undefined&&v!==null).map(long).filter(v=>v!=="0");
 requireThat(ids.length>0,"POLL_ID_UNAVAILABLE");
 requireThat(ids.every(v=>v===ids[0]),"POLL_ID_MISMATCH");
 return ids[0];
}
export function pollTarget(row,action,owner){
 const p=row?.message?.poll_message;requireThat(p,"NOT_A_POLL");
 const pollId=exactPollId(p);
 if(action.kind==="close")requireThat(String(row.sender_uid)===owner,"ONLY_OWN_POLLS_CAN_BE_CLOSED");
 if(action.kind==="vote"){
  const options=pollMetadata(p).options;
  requireThat(action.optionIds.every(id=>options.some(x=>x.id===id)),"POLL_OPTION_NOT_FOUND");
 }
 requireThat(p.result?.is_closed!==true,"POLL_ALREADY_CLOSED");
 return {pollId,p};
}
export function createPayload(a,peer,now){
 return {poll_message:{question:a.question,options:a.options.map((text,i)=>({id:i+1,text})),is_anonymous:a.anonymous,type:a.multiple?1:0},create_at:now,expeer:peer};
}
export function aggregateResult(p,full){
 const result=pollMetadata(p);
 const counts=new Map((Array.isArray(full)?full:[]).map(x=>[x.option_id,count(x.votes_count)]));
 return {...result,options:result.options.map(x=>({...x,votes:counts.get(x.id)??x.votes})),countsMayBeStale:!Array.isArray(full),readerIdentities:null};
}

export function pollMessagePayload(a,peer,rid,pollId){
 const id=long(pollId);requireThat(id!=="0","POLL_ID_UNAVAILABLE");
 const poll=createPayload(a,peer,0).poll_message;
 // Both locations identify the registered poll; include an initial result
 // envelope for clients that render the voting state from that message.
 return {peer,ex_peer:peer,rid,message:{poll_message:{...poll,poll_id:id,result:{poll_id:id,is_closed:false,voters_count:0,option_results:poll.options.map(o=>({option_id:o.id,votes_count:0})),chosen_option_ids:[]}}}};
}
export function verifiedPollMessage(row,{rid,owner,action,pollId}){
 try{
  if(long(row.rid)!==rid||String(row.sender_uid)!==owner)return false;
  const p=row.message?.poll_message;if(!p)return false;
  // Proto3 scalar defaults may be absent from the decoded object.
  if(exactPollId(p)!==pollId||p.question!==action.question||
     (p.is_anonymous??false)!==action.anonymous||(p.type??0)!==(action.multiple?1:0))return false;
  if(!Array.isArray(p.options)||p.options.length!==action.options.length)return false;
  if(!p.options.every((o,i)=>o.text===action.options[i]&&Number.isSafeInteger(o.id)&&o.id>=0))return false;
  if(new Set(p.options.map(o=>o.id)).size!==p.options.length)return false;
  refOf(row);return true;
 }catch{return false;}
}
