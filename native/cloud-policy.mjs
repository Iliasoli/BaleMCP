import {requireThat,id} from "./policy.mjs";
const READS=new Set(["bale_status","bale_approved_chats","bale_read_recent","bale_group_info"]);
export function cloudAllowed(name,args){
 if(!READS.has(name))return false;
 if(name==="bale_read_recent"&&args!==undefined&&args?.limit!==undefined&&(!Number.isInteger(args.limit)||args.limit<1||args.limit>20))return false;
 return true;
}
export function validateCloudWorker({home,uid,policy,owner,port}){
 requireThat(Number.isInteger(uid)&&uid>0&&/^\/var\/lib\/balemcp-cloud\/workers\/[a-z][a-z0-9-]{0,30}$/.test(home),"CLOUD_DEDICATED_OS_USER_REQUIRED");
 requireThat(typeof owner==="string"&&id(owner)===policy.owner,"CLOUD_ACCOUNT_MISMATCH");
 requireThat(policy.groupId&&policy.alias,"CLOUD_GROUP_REQUIRED");
 requireThat(!policy.send&&!policy.swa&&!policy.swaReplies&&!policy.queue&&!policy.moderation&&!policy.messageTools&&!policy.rangeDelete&&!policy.polls&&!policy.eventMonitor&&!policy.eventImages&&!policy.autoReplies&&!policy.autoImageReplies&&!policy.eventCallbackHost&&!policy.channel&&!(policy.privateChats??[]).length,"CLOUD_READ_ONLY_ENROLLMENT_REQUIRED");
 requireThat(typeof port==="string"&&/^[0-9]{5}$/.test(port)&&Number(port)>=18100&&Number(port)<=18199,"INVALID_CLOUD_WORKER_PORT");
 return Number(port);
}
