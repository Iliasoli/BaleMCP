import {spawn} from "node:child_process";
import {requireThat,SafeError} from "./policy.mjs";
export const GIF_LIMIT=12000000, PREVIEW_LIMIT=1000000;
export function isGifDocument(d){
 if(!d)return false;
 const mime=typeof d.mime_type==="string"?d.mime_type.trim().toLowerCase():"";
 return mime==="image/gif"||!!d.ext?.document_ex_gif||((!mime||mime==="application/octet-stream")&&typeof d.name==="string"&&/\.gif$/i.test(d.name));
}
export function animationMime(bytes){
 if(bytes.length>=13&&["GIF87a","GIF89a"].includes(bytes.toString("ascii",0,6)))return "image/gif";
 if(bytes.length>=12&&bytes.toString("ascii",4,8)==="ftyp")return "video/mp4";
 return null;
}
// Decode only a bounded time window; a contact sheet is supported by image-only MCP hosts.
// No external URLs, shell, disk cache, or unbounded output. Never expose source bytes as a still.
export async function gifPreview(bytes,format){
 requireThat(Buffer.isBuffer(bytes)&&bytes.length>0&&bytes.length<GIF_LIMIT&&animationMime(bytes)===format,"GIF_TYPE_MISMATCH");
 return await new Promise((resolve,reject)=>{
  const args=["-hide_banner","-loglevel","error","-nostdin","-max_alloc","67108864","-threads","1","-protocol_whitelist","pipe","-f",format==="image/gif"?"gif":"mov","-t","6","-i","pipe:0","-an","-sn","-dn","-filter_threads","1","-vf","select=isnan(prev_selected_t)+gte(t-prev_selected_t\\,0.5),scale=240:180:force_original_aspect_ratio=decrease,pad=240:180:(ow-iw)/2:(oh-ih)/2,tile=4x3:padding=2:margin=2","-frames:v","1","-threads","1","-c:v","png","-f","image2pipe","pipe:1"];
  let child;try{child=spawn("ffmpeg",args,{stdio:["pipe","pipe","ignore"],windowsHide:true});}catch{reject(new SafeError("GIF_DECODER_UNAVAILABLE"));return;}
  let done=false,n=0;const chunks=[];
  const fail=code=>{if(done)return;done=true;clearTimeout(timer);child.kill("SIGKILL");reject(new SafeError(code));};
  const timer=setTimeout(()=>fail("GIF_DECODE_TIMEOUT"),8000);timer.unref?.();
  child.on("error",e=>fail(e.code==="ENOENT"?"GIF_DECODER_UNAVAILABLE":"GIF_DECODE_FAILED"));
  child.stdin.on("error",()=>{});child.stdout.on("error",()=>fail("GIF_DECODE_FAILED"));
  child.stdout.on("data",c=>{if(done)return;n+=c.length;if(n>=PREVIEW_LIMIT){fail("GIF_PREVIEW_TOO_LARGE");return;}chunks.push(c);});
  child.on("close",code=>{if(done)return;if(code!==0||!n){fail("GIF_DECODE_FAILED");return;}const output=Buffer.concat(chunks);if(!output.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))){fail("GIF_DECODE_FAILED");return;}done=true;clearTimeout(timer);resolve(output);});
  child.stdin.end(bytes);
 });
}
