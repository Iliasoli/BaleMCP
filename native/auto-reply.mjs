import {requireThat,id,refOf,parseRef,canonicalAction} from "./policy.mjs";
export const AUTO_TTL=5*60*1000,AUTO_HOUR=6,AUTO_DAY=30;
export function authorizeEventReply({policy,event,delivered,row,text,now=Date.now()}){
 requireThat(policy.send===true&&policy.autoReplies===true&&policy.eventMonitor===true&&!!policy.eventCallbackHost,"AUTO_REPLIES_NOT_ENABLED");
 requireThat(event&&delivered===true&&event.name==="bale.message.created"&&event.data?.alias===policy.alias,"EVENT_NOT_DELIVERED");
 const ref=parseRef(event.data.messageRef),age=now-ref.date;
 requireThat(age>=0&&age<=AUTO_TTL,"EVENT_EXPIRED");
 requireThat(row&&refOf(row)===event.data.messageRef&&id(row.sender_uid)!==policy.owner,"EVENT_TARGET_MISMATCH");
 const source=row.message?.text_message?.text;
 requireThat(typeof source==="string"&&source.slice(0,2000)===event.data.text,"EVENT_CONTENT_CHANGED");
 requireThat(typeof text==="string"&&text.trim().length>0&&text.length<=600&&!/[\x00-\x08\x0b-\x1f\x7f]/u.test(text),"INVALID_AUTO_REPLY_TEXT");
 return canonicalAction({kind:"reply",messageRef:event.data.messageRef,text:"🤖 پاسخ خودکار: "+text.trim()});
}
export function checkAutoBudget(journal,eventHash,now){
 requireThat(!journal.some(x=>x.autoEventHash===eventHash),"EVENT_ALREADY_ANSWERED");
 const autos=journal.filter(x=>typeof x.autoEventHash==="string"&&x.at>now-86400000);
 requireThat(autos.length<AUTO_DAY&&autos.filter(x=>x.at>now-3600000).length<AUTO_HOUR,"AUTO_REPLY_BUDGET");
}
