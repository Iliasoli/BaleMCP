import {channelFor} from "./channels.mjs";
import {GIF_LIMIT,PREVIEW_LIMIT,isGifDocument,animationMime,gifPreview} from "./gif-preview.mjs";
import {createHash} from "node:crypto";
import {request} from "node:https";
import {lookup} from "node:dns/promises";
import {isIP} from "node:net";
import {requireThat,SafeError,long,refOf,id} from "./policy.mjs";

export const IMAGE_LIMIT=1000000; // strictly below one decimal MB
const MIMES=new Set(["image/jpeg","image/png","image/webp"]);
// DocumentMessage uses signed int64 on the wire, FileLocation uses uint64.
export function imageFileId(v){
 requireThat(typeof v==="string"||typeof v==="bigint"||Number.isSafeInteger(v),"IMAGE_FILE_ID_INVALID");
 const s=String(v);requireThat(/^-?[0-9]{1,20}$/.test(s),"IMAGE_FILE_ID_INVALID");
 const n=BigInt(s);
 requireThat(n!==0n&&n>=-(1n<<63n)&&n<(1n<<64n),"IMAGE_FILE_ID_INVALID");
 return BigInt.asUintN(64,n).toString();
}
function imageAccessHash(v){
 requireThat(typeof v==="string"||typeof v==="bigint"||Number.isSafeInteger(v),"IMAGE_ACCESS_HASH_INVALID");
 try{return long(v);}catch{throw new SafeError("IMAGE_ACCESS_HASH_INVALID");}
}
export function inspectImage(row,{channelId=null,allowGif=false}={}){
 const d=row?.message?.document_message;
 if(!d)return {reason:"not_document",descriptor:null};
 const mime=typeof d.mime_type==="string"?d.mime_type.trim().toLowerCase():"";
 const animation=isGifDocument(d);
 const mimeType=animation?(["image/gif","video/mp4"].includes(mime)?mime:"application/octet-stream"):(mime==="image/jpg"?"image/jpeg":mime);
 if(animation?!allowGif:(!MIMES.has(mimeType)||d.ext?.document_ex_video||d.ext?.document_ex_voice||d.ext?.document_ex_audio))return {reason:"unsupported_image_type",descriptor:null};
 const sizeBytes=d.file_size;
 if(!Number.isSafeInteger(sizeBytes)||sizeBytes<=0||sizeBytes>=(animation?GIF_LIMIT:IMAGE_LIMIT))return {reason:"image_size_invalid_or_over_limit",descriptor:null};
 try{
  const file={file_id:imageFileId(d.file_id),access_hash:imageAccessHash(d.access_hash)};
  // Anonymous channel posts can omit the sender; bind to the exact enrolled channel instead.
  const source=channelId===null?id(row.sender_uid):["channel",id(channelId),row.sender_uid===undefined||row.sender_uid===null||String(row.sender_uid)==="0"?"0":id(row.sender_uid)];
  const digest=createHash("sha256").update(JSON.stringify([refOf(row),source,file,mimeType,sizeBytes])).digest("hex");
  return {reason:"eligible",descriptor:{file,digest,meta:{mimeType,sizeBytes,...(animation?{animation:true}:{})},caption:typeof d.caption?.text==="string"?d.caption.text.slice(0,2000):""}};
 }catch(e){return {reason:e?.code==="IMAGE_FILE_ID_INVALID"?"invalid_file_id":e?.code==="IMAGE_ACCESS_HASH_INVALID"?"invalid_access_hash":"invalid_source_identity",descriptor:null};}
}
export function imageDescriptor(row,options){return inspectImage(row,options).descriptor;}
// Safe diagnostics: never expose the file identifier or access hash.
export function imageEligibility(row,options){const x=inspectImage(row,options);return {eligible:!!x.descriptor,reason:x.reason};}
export function imageUrl(raw){
 let u;try{u=new URL(raw);}catch{throw new SafeError("IMAGE_URL_REJECTED");}
 requireThat(u.protocol==="https:"&&!u.port&&!u.username&&!u.password&&!u.hash&&/^file-gw[a-z0-9-]*\.ble\.ir$/i.test(u.hostname)&&u.href.length<=4096,"IMAGE_URL_REJECTED");
 return u;
}
export function publicImageAddress(address){
 if(isIP(address)!==4)return false;
 const [a,b,c]=address.split(".").map(Number);
 return !(a===0||a===10||a===127||a>=224||a===100&&b>=64&&b<=127||a===169&&b===254||a===172&&b>=16&&b<=31||a===192&&(b===168||b===0||b===88&&c===99)||a===198&&(b===18||b===19||b===51&&c===100)||a===203&&b===0&&c===113);
}
export function imageMime(bytes){
 if(bytes.length>=8&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return "image/png";
 if(bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return "image/jpeg";
 if(bytes.length>=12&&bytes.toString("ascii",0,4)==="RIFF"&&bytes.toString("ascii",8,12)==="WEBP")return "image/webp";
 return null;
}
export async function downloadImage(raw,expected,limit=IMAGE_LIMIT){
 const u=imageUrl(raw),signal=AbortSignal.timeout(10000);
 let ips;
 try{ips=await Promise.race([lookup(u.hostname,{all:true,family:4}),new Promise((_,reject)=>signal.addEventListener("abort",()=>reject(new SafeError("IMAGE_TIMEOUT")),{once:true}))]);}
 catch{throw new SafeError("IMAGE_DNS_FAILED");}
 requireThat(ips.length&&ips.every(x=>publicImageAddress(x.address)),"IMAGE_ADDRESS_REJECTED");
 return await new Promise((resolve,reject)=>{
  const fail=code=>reject(new SafeError(code));
  const req=request({hostname:ips[0].address,port:443,servername:u.hostname,rejectUnauthorized:true,agent:false,family:4,method:"GET",path:u.pathname+u.search,headers:{Host:u.hostname,"Accept-Encoding":"identity"},signal},res=>{
   const declared=res.headers["content-length"];
   if(res.statusCode!==200||res.headers["content-encoding"]&&res.headers["content-encoding"]!=="identity"){res.destroy();fail("IMAGE_DOWNLOAD_REJECTED");return;}
   if(declared!==undefined&&(!/^\d+$/.test(declared)||Number(declared)!==expected||Number(declared)>=limit)){res.destroy();fail("IMAGE_SIZE_MISMATCH");return;}
   let n=0;const chunks=[];
   res.on("data",c=>{n+=c.length;if(n>expected||n>=limit){res.destroy();fail("IMAGE_TOO_LARGE");}else chunks.push(c);});
   res.on("error",()=>fail("IMAGE_DOWNLOAD_FAILED"));
   res.on("aborted",()=>fail("IMAGE_DOWNLOAD_FAILED"));
   res.on("end",()=>{if(n!==expected){fail("IMAGE_SIZE_MISMATCH");return;}resolve(Buffer.concat(chunks));});
  });
  req.on("error",()=>fail(signal.aborted?"IMAGE_TIMEOUT":"IMAGE_DOWNLOAD_FAILED"));req.end();
 });
}
export async function readEventImage({backend,g,event,digest,download=downloadImage,preview=gifPreview}){
 const channel=event.data.sourceKind==="channel";
 const c=channelFor(backend.policy,event.data.alias);
 if(channel){requireThat(c&&c.images===true&&c.id!==backend.policy.groupId&&g.id===c.id&&event.data.alias===c.alias,"CHANNEL_IMAGE_NOT_APPROVED");}
 else requireThat(g.id===backend.policy.groupId&&event.data.alias===backend.policy.alias,"GROUP_NOT_APPROVED");
 const t=await backend.target(g,event.data.messageRef,false);
 requireThat(refOf(t.row)===event.data.messageRef&&(channel||id(t.row.sender_uid)!==backend.policy.owner),"IMAGE_SOURCE_CHANGED");
 const allowGif=channel?c.gifs===true:backend.policy.eventGifs===true;
 const d=imageDescriptor(t.row,{channelId:channel?c.id:null,allowGif});
 requireThat(d&&d.digest===digest,"IMAGE_SOURCE_CHANGED");
 const reply=await backend.rpc("ai.bale.server.Files","GetNasimFileUrl","GetNasimFileUrl","GetNasimFileUrl",{file:{...d.file,file_storage_version:{value:1}}});
 const location=reply?.file_url;
 requireThat(location&&typeof location.url==="string"&&(location.file_id===undefined||imageFileId(location.file_id)===d.file.file_id),"IMAGE_LOCATION_UNVERIFIED");
 const url=imageUrl(location.url);
 const limit=d.meta.animation?GIF_LIMIT:IMAGE_LIMIT;
 const bytes=await download(url.href,d.meta.sizeBytes,limit);
 requireThat(Buffer.isBuffer(bytes)&&bytes.length===d.meta.sizeBytes&&bytes.length<limit,"IMAGE_SIZE_MISMATCH");
 if(d.meta.animation){
  const format=animationMime(bytes);requireThat(format&&(d.meta.mimeType==="application/octet-stream"||format===d.meta.mimeType),"GIF_TYPE_MISMATCH");
  const sheet=await preview(bytes,format);requireThat(Buffer.isBuffer(sheet)&&sheet.length<PREVIEW_LIMIT&&imageMime(sheet)==="image/png","GIF_PREVIEW_INVALID");
  return {metadata:{alias:event.data.alias,messageRef:event.data.messageRef,...(channel?{sourceKind:"channel"}:{}),...d.meta,sourceMimeType:format,preview:"sampled_contact_sheet",maximumSeconds:6,maximumFrames:12},image:{type:"image",mimeType:"image/png",data:sheet.toString("base64")}};
 }
 requireThat(imageMime(bytes)===d.meta.mimeType,"IMAGE_TYPE_MISMATCH");
 return {metadata:{alias:event.data.alias,messageRef:event.data.messageRef,...(channel?{sourceKind:"channel"}:{}),...d.meta},image:{type:"image",mimeType:d.meta.mimeType,data:bytes.toString("base64")}};
}
