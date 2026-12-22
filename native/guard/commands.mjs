import {parseMention,planMention} from "./mentions.mjs";
// Fixed Persian grammar. No command is inferred from arbitrary group text.
export const help=[
 "منشن — روی پیام مستقیم عضو ریپلای کن",
 "منشن ۱۲۳۴۵ — با شناسهٔ عددی عضو",
 "ثبت نام علی — روی پیام عضو، سپس منشن علی در پیام مستقل",
 "حذف نام علی — پاک کردن نام مستعار",
 "قفل گروه — حذف پیام‌های جدید اعضای عادی تا زمان باز شدن",
 "باز کردن گروه یا باز گروه — پایان قفل",
 "بن — در پاسخ به پیام عضو، مسدود کردن او در بله",
 "سکوت ۱۰۰۰ یا سکوت هزار — در پاسخ به پیام عضو، حذف پیام‌های بعدی او برای هزار دقیقه",
 "رفع سکوت — در پاسخ به پیام قبلی همان عضو",
 "وضعیت گروه — نمایش قفل و تعداد سکوت‌ها",
 "راهنمای گارد — نمایش فرمان‌ها",
 "قفل و سکوت با حذف پس از ارسال کار می‌کنند. ممکن است پیام موقتاً دیده شود."
].join("\n");

const commands=new Map([
 ["قفل گروه","lock"],["باز گروه","unlock"],["باز کردن گروه","unlock"],
 ["بازکردن گروه","unlock"],["رفع قفل گروه","unlock"],["بن","ban"],
 ["رفع سکوت","unmute"],["وضعیت گروه","status"],["راهنمای گارد","help"]
]);
export function parseCommand(raw){
 if(typeof raw!=="string"||raw.length>80||/[\r\n]/u.test(raw))return null;
 const text=raw.trim().replace(/ك/g,"ک").replace(/ي/g,"ی").replace(/[ \t\u200c]+/gu," ")
  .replace(/[۰-۹٠-٩]/gu,c=>String(c.charCodeAt(0)&15));
 if(commands.has(text))return {kind:commands.get(text)};
 const mention=parseMention(text);
 if(mention)return mention;
 const match=/^سکوت (هزار|[1-9][0-9]{0,4})$/u.exec(text);
 if(!match)return null;
 const minutes=match[1]==="هزار"?1000:Number(match[1]);
 return minutes<=43200?{kind:"mute",minutes}:null;
}

export const groupType=chat=>["group","supergroup"].includes(chat?.type);
const userId=n=>Number.isSafeInteger(n)&&n>0;
const admin=m=>m?.status==="administrator"||m?.status==="creator";
export const permitted=(m,right)=>m?.status==="creator"||(m?.status==="administrator"&&m[right]===true);
const ordinary=m=>m?.status==="member"||(m?.status==="restricted"&&m.is_member===true);
const forwarded=m=>Object.keys(m).some(k=>k.startsWith("forward_")||k==="via_bot");
const inGroup=(m,id)=>groupType(m?.chat)&&m.chat.id===id&&userId(m.message_id);
const direct=m=>userId(m?.from?.id)&&m.from.is_bot===false&&!m.sender_chat;
const targetCommands=new Set(["ban","mute","unmute"]);
export const emptyState=()=>({offset:0,lockedAt:null,mutes:{}});
export function prune(state,now){
 for(const [key,value] of Object.entries(state.mutes))if(value.until<=now)delete state.mutes[key];
}

// plan() only reads membership. The runner durably advances the update cursor
// before any external write and never resubmits an uncertain command.
export async function plan({groupId,botId,admins,member,started},state,update,now){
 prune(state,now);
 const m=update.message;
 if(!inGroup(m,groupId)||!direct(m)||m.from.id===botId||!Number.isSafeInteger(m.date)||
    m.date<started||m.date>now||now-m.date>60)return null;
 const sender=m.from.id;
 const command=admins.has(sender)&&!forwarded(m)&&!m.edit_date&&!m.entities?.length?parseCommand(m.text):null;
 const mute=state.mutes[sender];
 const blocked=(state.lockedAt!==null&&m.date>=state.lockedAt)||(mute&&m.date>=mute.from&&m.date<mute.until);
 if(!command&&!blocked)return null;
 const actor=await member(sender);
 if(actor?.user?.id!==sender)return null;
 if(!command||!admin(actor)){
  if(!blocked||!ordinary(actor))return null;
  const bot=await member(botId);
  if(bot?.user?.id!==botId||!permitted(bot,"can_delete_messages"))return null;
  return {method:"deleteMessage",args:{message_id:m.message_id}};
 }
 const {kind,minutes}=command;
 if(["mentionReply","mentionName","mentionId","saveName","forgetName"].includes(kind)){
  const source=m.reply_to_message;
  const reply=inGroup(source,groupId)&&direct(source)&&!forwarded(source)?source:null;
  return planMention(command,state,m,reply,botId,member);
 }
 if(kind==="help")return {reply:help};
 if(kind==="status")return {reply:"قفل گروه "+(state.lockedAt===null?"خاموش":"روشن")+" است. تعداد سکوت‌های فعال "+Object.keys(state.mutes).length};
 const right=kind==="ban"?"can_restrict_members":"can_delete_messages";
 const bot=await member(botId);
 if(bot?.user?.id!==botId||!permitted(actor,right)||!permitted(bot,right))
  return {reply:"دسترسی لازم برای این فرمان تأیید نشد."};
 if(targetCommands.has(kind)){
  const reply=m.reply_to_message;
  if(!inGroup(reply,groupId)||!direct(reply)||forwarded(reply)||reply.from.id===sender||reply.from.id===botId)
   return {reply:"روی پیام مستقیم یک عضو عادی ریپلای کن."};
  const uid=reply.from.id;
  const target=await member(uid);
  if(target?.user?.id!==uid||!ordinary(target)||admins.has(uid))
   return {reply:"عضو عادی تأیید نشد یا کاربر محافظت شده است."};
  if(kind==="ban")return {method:"banChatMember",args:{user_id:uid},reply:"عضو مسدود شد."};
  if(kind==="unmute"){
   delete state.mutes[uid];
   return {reply:"سکوت این عضو برداشته شد."};
  }
  state.mutes[uid]={from:m.date,until:m.date+minutes*60};
  return {reply:"سکوت به مدت "+minutes+" دقیقه فعال شد. پیام‌های جدید این عضو پس از ارسال حذف می‌شوند."};
 }
 if(kind==="lock"){
  state.lockedAt=m.date;
  return {reply:"قفل فعال شد. پیام‌های جدید اعضای عادی پس از ارسال حذف می‌شوند."};
 }
 if(kind==="unlock"){
  state.lockedAt=null;
  return {reply:"قفل گروه باز شد. سکوت‌های جداگانه همچنان فعال‌اند."};
 }
 return null;
}
