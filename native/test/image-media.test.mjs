import test from "node:test";
import assert from "node:assert/strict";
import {imageDescriptor,imageUrl,publicImageAddress,imageMime,readEventImage,IMAGE_LIMIT,imageFileId,imageEligibility} from "../image-media.mjs";
const bytes=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=","base64");
const row={rid:"5",date:1797924000000,sender_uid:20,message:{document_message:{file_id:"71",access_hash:"123",file_size:bytes.length,mime_type:"image/png"}}};
const event={data:{alias:"school",messageRef:"5|1797924000000",image:{mimeType:"image/png",sizeBytes:bytes.length}}},g={id:"100"};
const fixture=()=>({policy:{groupId:"100",owner:"10",alias:"school"},target:async()=>({row}),rpc:async(s,m,q,r,p)=>{assert.equal(s,"ai.bale.server.Files");assert.equal(m,"GetNasimFileUrl");assert.equal(p.file.file_id,"71");return {file_url:{file_id:"71",url:"https://file-gw1.ble.ir/image?sig=test"}};}});
test("image metadata strictly enforces size, MIME, and file id",()=>{
 assert.ok(imageDescriptor(row));for(const size of [0,IMAGE_LIMIT,IMAGE_LIMIT+1])assert.equal(imageDescriptor({...row,message:{document_message:{...row.message.document_message,file_size:size}}}),null);
 for(const mime_type of ["image/svg+xml","application/pdf","image/gif"])assert.equal(imageDescriptor({...row,message:{document_message:{...row.message.document_message,mime_type}}}),null);
});
test("image destinations reject redirects by policy, non-Bale hosts, credentials and private addresses",()=>{
 assert.equal(imageUrl("https://file-gw1.ble.ir/p").hostname,"file-gw1.ble.ir");
 for(const u of ["http://file-gw1.ble.ir/a","https://file-gw1.ble.ir.evil.test/a","https://user@file-gw1.ble.ir/a","https://127.0.0.1/a","https://file-gw1.ble.ir:8080/a"])assert.throws(()=>imageUrl(u),/IMAGE_URL_REJECTED/);
 for(const ip of ["127.0.0.1","10.1.1.1","192.168.1.2","169.254.169.254","::1"])assert.equal(publicImageAddress(ip),false);
});
test("returns exact image content rather than text base64",async()=>{
 const x=await readEventImage({backend:fixture(),g,event,digest:imageDescriptor(row).digest,download:async()=>bytes});
 assert.equal(x.image.type,"image");assert.equal(x.image.mimeType,"image/png");assert.deepEqual(Buffer.from(x.image.data,"base64"),bytes);assert.equal(x.metadata.sizeBytes,bytes.length);
});
test("changed sources, size mismatches and mislabeled bytes are rejected",async()=>{
 const input={backend:fixture(),g,event,digest:imageDescriptor(row).digest};
 await assert.rejects(readEventImage({...input,digest:"bad",download:async()=>bytes}),/IMAGE_SOURCE_CHANGED/);
 await assert.rejects(readEventImage({...input,download:async()=>Buffer.alloc(bytes.length+1)}),/IMAGE_SIZE_MISMATCH/);
 await assert.rejects(readEventImage({...input,download:async()=>Buffer.alloc(bytes.length)}),/IMAGE_TYPE_MISMATCH/);
});

test("channel image requires opt-in and the exact enrolled channel; anonymous posts work",async()=>{const post={...row,sender_uid:0};const c={id:"200",alias:"schoolchannel",images:true};const b=fixture();b.policy.channel=c;b.target=async()=>({row:post});const evt={data:{...event.data,alias:c.alias,sourceKind:"channel"}};const digest=imageDescriptor(post,{channelId:c.id}).digest;const input={backend:b,g:{id:"200"},event:evt,digest,download:async()=>bytes};assert.equal((await readEventImage(input)).image.type,"image");assert.equal(imageDescriptor(post),null);assert.notEqual(digest,imageDescriptor(post,{channelId:"201"}).digest);await assert.rejects(readEventImage({...input,g:{id:"201"}}),/CHANNEL_IMAGE_NOT_APPROVED/);await assert.rejects(readEventImage({...input,event:{data:{...evt.data,alias:"wrong"}}}),/CHANNEL_IMAGE_NOT_APPROVED/);c.images=false;await assert.rejects(readEventImage(input),/CHANNEL_IMAGE_NOT_APPROVED/);});

test("signed document int64 IDs are converted exactly into unsigned file location IDs",async()=>{
 const signed="-9223372036854775808",unsigned="9223372036854775808";
 assert.equal(imageFileId(signed),unsigned);
 assert.equal(imageFileId("-1"),"18446744073709551615");
 assert.equal(imageFileId(unsigned),unsigned);
 for(const bad of [0,"0","18446744073709551616","-9223372036854775809",Number.MAX_SAFE_INTEGER+1])assert.throws(()=>imageFileId(bad),/IMAGE_FILE_ID_INVALID/);
 const post={...row,message:{document_message:{...row.message.document_message,file_id:signed}}};
 const b=fixture();b.target=async()=>({row:post});
 b.rpc=async(s,m,q,r,p)=>{assert.equal(p.file.file_id,unsigned);return {file_url:{file_id:signed,url:"https://file-gw1.ble.ir/image?sig=test"}};};
 const result=await readEventImage({backend:b,g,event,digest:imageDescriptor(post).digest,download:async()=>bytes});
 assert.equal(result.image.type,"image");
});
test("image eligibility diagnostics never expose access hashes or file IDs",()=>{
 const doc=row.message.document_message;
 for(const [patch,reason] of [[{file_id:0},"invalid_file_id"],[{access_hash:undefined},"invalid_access_hash"],[{file_size:1000000},"image_size_invalid_or_over_limit"],[{mime_type:"application/pdf"},"unsupported_image_type"]]){
  const result=imageEligibility({...row,message:{document_message:{...doc,...patch}}});
  assert.deepEqual(result,{eligible:false,reason});assert.ok(!JSON.stringify(result).includes(doc.access_hash));
 }
 assert.deepEqual(imageEligibility({...row,message:{document_message:{...doc,mime_type:"IMAGE/PNG"}}}),{eligible:true,reason:"eligible"});
});
