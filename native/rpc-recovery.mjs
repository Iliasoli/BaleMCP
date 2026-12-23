// Persist only rate-limit metadata. No tokens, IDs, response messages or payloads.
import {requireThat} from "./policy.mjs";
export const RATE_MIN_MS=15*60*1000,RATE_MAX_MS=2*60*60*1000,RATE_STRIKE_WINDOW_MS=24*60*60*1000,IDLE_CHECK_MS=300000;
export function isRateLimited(error){
 const e=error??{},message=typeof e.message==="string"?e.message.slice(0,512):"";
 return (e.name==="BaleRpcError"&&e.code===8)||/rate[ _-]?limit|too[ _-]?many[ _-]?requests|resource[ _-]?exhausted|flood[ _-]?wait/i.test(message);
}
export function safeRpcCode(e){
 return e?.name==="BaleRpcError"&&Number.isInteger(e.code)&&e.code>=0&&e.code<=65535?e.code:null;
}
export function safeMethod(method){
 return typeof method==="string"&&/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(method)?method:null;
}
export function loadRateLimit(value){
 if(value===undefined||value===null)return null;
 requireThat(value&&typeof value==="object"&&!Array.isArray(value)&&Object.keys(value).every(k=>["until","lastAt","strikes","rpcCode","method","manualHold"].includes(k)),"INVALID_RPC_RATE_LIMIT_STATE");
 requireThat(Number.isSafeInteger(value.lastAt)&&value.lastAt>=0&&Number.isSafeInteger(value.until)&&value.until>=value.lastAt&&value.until-value.lastAt<=RATE_MAX_MS&&Number.isInteger(value.strikes)&&value.strikes>=1&&value.strikes<=30,"INVALID_RPC_RATE_LIMIT_STATE");
 requireThat(value.rpcCode===null||Number.isInteger(value.rpcCode)&&value.rpcCode>=0&&value.rpcCode<=65535,"INVALID_RPC_RATE_LIMIT_STATE");
 requireThat(value.method===null||safeMethod(value.method)===value.method,"INVALID_RPC_RATE_LIMIT_STATE");
 requireThat(value.manualHold===undefined||typeof value.manualHold==="boolean","INVALID_RPC_RATE_LIMIT_STATE");
 return {until:value.until,lastAt:value.lastAt,strikes:value.strikes,rpcCode:value.rpcCode,method:value.method,manualHold:value.manualHold??(value.strikes>=3)};
}
export function recordRateLimit(previous,now,method,error){
 const p=loadRateLimit(previous);
 const strikes=p&&now-p.lastAt<RATE_STRIKE_WINDOW_MS?Math.min(30,p.strikes+1):1;
 const delay=Math.min(RATE_MAX_MS,RATE_MIN_MS*2**Math.min(3,strikes-1));
 return {until:now+delay,lastAt:now,strikes,rpcCode:safeRpcCode(error),method:safeMethod(method),manualHold:strikes>=3};
}
export function rateLimitStatus(value,now){
 return value?{active:value.until>now,retryAt:value.until>now?new Date(value.until).toISOString():null,lastAt:new Date(value.lastAt).toISOString(),strikes:value.strikes,rpcCode:value.rpcCode,method:value.method,manualHold:value.manualHold??(value.strikes>=3)}:null;
}
