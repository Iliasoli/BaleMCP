import {requireThat,id,refOf,parseRef,canonicalAction} from "./policy.mjs";
import {imageDescriptor} from "./image-media.mjs";
import {replyTrigger} from "./reply-trigger.mjs";
export const AUTO_TTL=5*60*1000,AUTO_HOUR=30,AUTO_DAY=100,AUTO_COOLDOWN_MS=10000,MANUAL_COOLDOWN_MS=30000,AUTO_BACKOFF_MS=300000,EVENT_TICK_MS=1000;
export function authorizeEventReply({policy,event,delivered,row,quotedRow=null,text,now=Date.now()}){
 requireThat(policy.send===true&&policy.autoReplies===true&&policy.eventMonitor===true&&!!policy.eventCallbackHost,"AUTO_REPLIES_NOT_ENABLED");
 requireThat(event&&delivered===true&&event.name==="bale.message.created"&&event.data?.alias===policy.alias,"EVENT_NOT_DELIVERED");
 requireThat(event.data.sourceKind!=="channel","CHANNEL_READ_ONLY");
 requireThat(event.data.sourceKind!=="private","PRIVATE_CHAT_READ_ONLY");
 if(event.data.contentKind==="gif"&&!event.data.image)requireThat(false,"GIF_PREVIEW_UNAVAILABLE");
 if(event.data.image)requireThat(policy.autoImageReplies===true&&policy.eventImages===true&&(!event.data.image.animation||policy.eventGifs===true),"AUTO_REPLY_IMAGE_NOT_ENABLED");
 const ref=parseRef(event.data.messageRef),age=now-ref.date;
 requireThat(age>=0&&age<=AUTO_TTL,"EVENT_EXPIRED");
 requireThat(row&&refOf(row)===event.data.messageRef&&id(row.sender_uid)!==policy.owner,"EVENT_TARGET_MISMATCH");
 if(event.data.image){
  requireThat(event.imageDigest&&event.imageReadDigest===event.imageDigest,"AUTO_REPLY_IMAGE_NOT_READ");
  const d=imageDescriptor(row,{allowGif:policy.eventGifs===true});
  requireThat(d&&d.digest===event.imageDigest&&d.caption===event.data.text&&d.meta.mimeType===event.data.image.mimeType&&d.meta.sizeBytes===event.data.image.sizeBytes,"EVENT_CONTENT_CHANGED");
 }else{
  const source=row.message?.text_message?.text;
  requireThat(typeof source==="string"&&source.slice(0,2000)===event.data.text,"EVENT_CONTENT_CHANGED");
 }
 requireThat(replyTrigger(row,policy,quotedRow)!=="none","AUTO_REPLY_NOT_ADDRESSED");
 requireThat(typeof text==="string"&&text.trim().length>0&&text.length<=600&&!/[\x00-\x08\x0b-\x1f\x7f]/u.test(text),"INVALID_AUTO_REPLY_TEXT");
 return canonicalAction({kind:"reply",messageRef:event.data.messageRef,text:"🤖 پاسخ خودکار: "+text.trim()});
}
export function checkAutoBudget(journal,eventHash,now){
 requireThat(!journal.some(x=>x.autoEventHash===eventHash),"EVENT_ALREADY_ANSWERED");
 const autos=journal.filter(x=>typeof x.autoEventHash==="string"&&x.at>now-86400000);
 requireThat(autos.length<AUTO_DAY&&autos.filter(x=>x.at>now-3600000).length<AUTO_HOUR,"AUTO_REPLY_BUDGET");
}

// A short interval applies only between two eligible owner writes.
// Old journal entries and privileged actions keep the full cooldown.
export function writeDueAt(journal,automatic=false,intervalMs=MANUAL_COOLDOWN_MS){
 requireThat(Number.isSafeInteger(intervalMs)&&intervalMs>=5000&&intervalMs<=MANUAL_COOLDOWN_MS,"INVALID_WRITE_INTERVAL");
 return journal.reduce((due,x)=>{
  if(!Number.isSafeInteger(x.at))return due;
  const wait=automatic
   ? (typeof x.autoEventHash==="string"?AUTO_COOLDOWN_MS:MANUAL_COOLDOWN_MS)
   : (x.paced===true?intervalMs:MANUAL_COOLDOWN_MS);
  return Math.max(due,x.at+wait);
 },0);
}
export function checkWriteCooldown(journal,now,automatic,intervalMs){
 requireThat(now>=writeDueAt(journal,automatic,intervalMs),"WRITE_RATE_LIMIT");
}
export function checkAutoBackoff(until,now){
 requireThat(!Number.isSafeInteger(until)||until<=now,"AUTO_REPLY_BACKOFF");
}
export function nextAutoBackoff(previous,now){
 return Math.max(Number.isSafeInteger(previous)?previous:0,now+AUTO_BACKOFF_MS);
}
export function autoFailureNeedsBackoff(code){
 return typeof code==="string"&&(/^(?:BALE_RPC_FAILED_|BALE_CONNECTION_FAILED$|BALE_RATE_LIMITED$)/.test(code));
}
