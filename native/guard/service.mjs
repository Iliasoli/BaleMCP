import {plan,permitted,groupType} from "./commands.mjs";

export function configuration(env){
 const groupId=Number(env.BALE_GUARD_GROUP);
 const ids=(env.BALE_GUARD_ADMINS??"").split(",").map(x=>x.trim());
 if(!/^-?[1-9]\d*$/.test(env.BALE_GUARD_GROUP??"")||!Number.isSafeInteger(groupId)||
    !ids.every(x=>/^[1-9]\d*$/.test(x)&&Number.isSafeInteger(Number(x)))||
    !/^[a-zA-Z0-9:_-]+$/.test(env.BALE_GUARD_TOKEN??""))throw Error("INVALID_GUARD_SETTINGS");
 return {groupId,admins:new Set(ids.map(Number)),token:env.BALE_GUARD_TOKEN};
}

export function botAPI(token,request=fetch){
 return async(method,body={})=>{
  const response=await request("https://tapi.bale.ai/bot"+token+"/"+method,{
   method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body),
   redirect:"error",signal:AbortSignal.timeout(35000)
  });
  const result=await response.json();
  if(!response.ok||result?.ok!==true){
   const seconds=Number(result?.parameters?.retry_after);
   throw Object.assign(Error("BALE_API_FAILED"),{retryAfter:Number.isSafeInteger(seconds)&&seconds>0?seconds:5});
  }
  return result.result;
 };
}

export async function connect({groupId,admins},api){
 const me=await api("getMe");
 const group=await api("getChat",{chat_id:groupId});
 if(!me?.is_bot||!Number.isSafeInteger(me.id)||!groupType(group)||group.id!==groupId)
  throw Error("GUARD_GROUP_UNVERIFIED");
 const member=user_id=>api("getChatMember",{chat_id:groupId,user_id});
 const bot=await member(me.id);
 if(bot?.user?.id!==me.id||!permitted(bot,"can_delete_messages")||!permitted(bot,"can_restrict_members"))
  throw Error("GUARD_RIGHTS_REQUIRED");
 return {groupId,admins,member,botId:me.id};
}

export async function handle(context,state,update,now,save,api){
 if(!Number.isSafeInteger(update?.update_id)||update.update_id<0||update.update_id>=Number.MAX_SAFE_INTEGER)
  throw Error("BAD_UPDATE");
 if(update.update_id<state.offset)return;
 const next=structuredClone(state);
 const action=await plan(context,next,update,now);
 next.offset=update.update_id+1;
 await save(next);
 Object.assign(state,next);
 if(!action)return;
 const chat_id=context.groupId;
 if(action.method){
  const ok=await api(action.method,{chat_id,...action.args});
  if(ok!==true)throw Error("WRITE_UNCONFIRMED");
 }
 if(action.reply)await api("sendMessage",{chat_id,text:action.reply,
  ...(action.replyTo?{reply_to_message_id:action.replyTo}:{}),
  ...(Number.isSafeInteger(update.message.message_thread_id)?{message_thread_id:update.message.message_thread_id}:{})
 });
}
