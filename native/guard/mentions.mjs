// The caller has already normalized Persian digits, whitespace and letters.
export const validNickname=name=>typeof name==="string"&&/^[\p{L}][\p{L}\p{M} 0-9]{0,31}$/u.test(name);
export function parseMention(text){
 if(text==="منشن")return {kind:"mentionReply"};
 const match=/^(منشن|ثبت نام|حذف نام) (.+)$/u.exec(text);
 if(!match)return null;
 const [,verb,arg]=match;
 if(verb==="منشن"&&/^[1-9][0-9]*$/.test(arg)&&Number.isSafeInteger(Number(arg)))
  return {kind:"mentionId",uid:Number(arg)};
 if(!validNickname(arg))return null;
 const kind=verb==="ثبت نام"?"saveName":verb==="حذف نام"?"forgetName":"mentionName";
 return {kind,name:arg};
}

export function validNames(names){
 return names!==null&&typeof names==="object"&&!Array.isArray(names)&&Object.keys(names).length<=500&&
  Object.entries(names).every(([key,id])=>key.startsWith(":")&&validNickname(key.slice(1))&&Number.isSafeInteger(id)&&id>0);
}

export async function planMention(command,state,m,reply,botId,member){
 const {kind,name}=command;
 const names=state.names??{};
 const key=":"+name;
 const known=Object.hasOwn(names,key);
 if(kind==="forgetName"){
  if(!known)return {reply:"این نام ثبت نشده است."};
  delete names[key];
  return {reply:"نام مستعار حذف شد."};
 }
 const usesReply=kind==="mentionReply"||kind==="saveName";
 if(usesReply&&!reply)return {reply:"روی پیام مستقیم عضو ریپلای کن."};
 if(!usesReply&&m.reply_to_message)return {reply:"برای منشن با نام یا شناسه، فرمان را بدون ریپلای بفرست."};
 if(kind==="mentionName"&&!known)return {reply:"این نام ثبت نشده است."};
 const uid=usesReply?reply.from.id:kind==="mentionId"?command.uid:names[key];
 if(uid===botId||uid===m.from.id)return {reply:"یک عضو دیگر را انتخاب کن."};
 const target=await member(uid);
 const active=["member","administrator","creator"].includes(target?.status)||
  (target?.status==="restricted"&&target.is_member===true);
 if(!active||target?.user?.id!==uid||target.user.is_bot!==false)
  return {reply:"عضویت این کاربر تأیید نشد."};
 if(kind==="saveName"){
  if(known&&names[key]!==uid)return {reply:"این نام برای شخص دیگری ثبت شده است. ابتدا نام قبلی را حذف کن."};
  if(!known&&Object.keys(names).length>=500)return {reply:"ظرفیت ۵۰۰ نام تکمیل است."};
  names[key]=uid;
  state.names=names;
  return {reply:"نام مستعار ثبت شد."};
 }
 // Never inject display names into Markdown. A profile link is best effort.
 const username=target.user.username;
 const label=typeof username==="string"&&/^[A-Za-z0-9_]{1,64}$/.test(username)
  ?"@"+username:"["+(name??"عضو گروه")+"](bale://user?id="+uid+")";
 return {reply:label,...(usesReply?{replyTo:reply.message_id}:{})};
}
