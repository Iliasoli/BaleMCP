import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {GIF_LIMIT,PREVIEW_LIMIT,isGifDocument,gifPreview,animationMime} from "../gif-preview.mjs";
import {imageDescriptor,readEventImage,imageMime} from "../image-media.mjs";
import {EventMonitor} from "../events.mjs";
import {authorizeEventReply} from "../auto-reply.mjs";
import {contentMetadata} from "../enrichment.mjs";
const now=1797924000000;
const policy={owner:"10",groupId:"100",alias:"school",send:true,autoReplies:true,eventMonitor:true,eventCallbackHost:"receiver.example.com",eventImages:true,eventGifs:true,autoImageReplies:true};
const bytes=Buffer.from("R0lGODlhEAAQAIEAAP8AAAAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQAMgAAACwAAAAAEAAQAAAIHQABCBxIsKDBgwgTKlzIsKHDhxAjSpxIsaLFgQEBACH5BAEyAAEALAAAAAAQABAAgQCAAAAAAAAAAAAAAAgdAAEIHEiwoMGDCBMqXMiwocOHECNKnEixosWBAQEAIfkEATIAAQAsAAAAABAAEACBAAD/AAAAAAAAAAAACB0AAQgcSLCgwYMIEypcyLChw4cQI0qcSLGixYEBAQA7","base64");
const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=","base64");
const row=(patch={})=>({rid:"5",date:now,sender_uid:20,message:{document_message:{file_id:"71",access_hash:"123",file_size:bytes.length,mime_type:"image/gif",...patch}}});
const backend=r=>({policy,ready:true,group:async()=>({id:"100"}),target:async()=>({row:r,names:new Map()}),rpc:async()=>({file_url:{file_id:"71",url:"https://file-gw1.ble.ir/gif"}})});
async function observed(r,p=policy){const m=new EventMonitor(p,{now:()=>now});m.ingest({update:{composed_update:{message:{...r,peer:{id:100,type:2}}}}});await m.flush(backend(r));return m.recent().events[0];}
test("GIF MIME, filename and Bale GIF marker classify without treating ordinary MP4 as animation",()=>{
 assert.ok(isGifDocument({mime_type:"image/gif"}));assert.ok(isGifDocument({name:"x.GIF",mime_type:"application/octet-stream"}));assert.ok(isGifDocument({mime_type:"video/mp4",ext:{document_ex_gif:{}}}));assert.equal(isGifDocument({mime_type:"video/mp4",ext:{document_ex_video:{}}}),false);
 assert.equal(contentMetadata(row()).kind,"gif");assert.equal(animationMime(bytes),"image/gif");
 assert.equal(imageDescriptor(row()),null);assert.equal(imageDescriptor(row(),{allowGif:true}).meta.animation,true);
});
test("all opted-in GIF events are visible independently of reply trigger, including oversized metadata",async()=>{
 const r=row(),e=await observed(r);assert.equal(e.data.replyTrigger,"none");assert.equal(e.data.contentKind,"gif");assert.equal(e.data.image.animation,true);
 const addressed=await observed(row({caption:{text:"dot"}}));assert.equal(addressed.data.replyTrigger,"name");
 const big=await observed(row({file_size:GIF_LIMIT}));assert.equal(big.data.contentKind,"gif");assert.equal(big.data.image,undefined);assert.equal(big.data.mediaUnavailable,"image_size_invalid_or_over_limit");
 assert.equal(await observed(r,{...policy,eventGifs:false}),undefined);
});
test("GIF preview reader checks source and opt-in and returns PNG rather than original animation",async()=>{
 const r=row(),e=await observed(r);const input={backend:backend(r),g:{id:"100"},event:e,digest:e.imageDigest,download:async(_url,size,limit)=>{assert.equal(size,bytes.length);assert.equal(limit,GIF_LIMIT);return bytes;},preview:async(b,m)=>{assert.deepEqual(b,bytes);assert.equal(m,"image/gif");return png;}};
 const x=await readEventImage(input);assert.equal(x.image.mimeType,"image/png");assert.equal(x.metadata.preview,"sampled_contact_sheet");assert.equal(x.metadata.sourceMimeType,"image/gif");
 await assert.rejects(readEventImage({...input,backend:{...input.backend,policy:{...policy,eventGifs:false}}}),/IMAGE_SOURCE_CHANGED/);
 await assert.rejects(readEventImage({...input,download:async()=>Buffer.alloc(bytes.length)}),/GIF_TYPE_MISMATCH/);
});
test("GIF visibility never overrides addressed-only reply or exact preview-read requirement",async()=>{
 const r=row(),e=await observed(r);Object.defineProperty(e,"imageReadDigest",{value:e.imageDigest});assert.throws(()=>authorizeEventReply({policy,event:e,delivered:true,row:r,text:"hi",now}),/AUTO_REPLY_NOT_ADDRESSED/);
 const addressed=row({caption:{text:"dot"}}),a=await observed(addressed);assert.throws(()=>authorizeEventReply({policy,event:a,delivered:true,row:addressed,text:"hi",now}),/AUTO_REPLY_IMAGE_NOT_READ/);
 Object.defineProperty(a,"imageReadDigest",{value:a.imageDigest});assert.ok(authorizeEventReply({policy,event:a,delivered:true,row:addressed,text:"hi",now}).text.includes("hi"));
});
test("real FFmpeg GIF decode returns a bounded PNG contact sheet",{skip:spawnSync("ffmpeg",["-version"],{stdio:"ignore"}).status!==0},async()=>{
 const image=await gifPreview(bytes,"image/gif");assert.equal(imageMime(image),"image/png");assert.ok(image.length<PREVIEW_LIMIT);assert.equal(image.readUInt32BE(16),970);assert.equal(image.readUInt32BE(20),548);
});
