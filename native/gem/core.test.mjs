import test from "node:test";
import assert from "node:assert/strict";
import {chatTurn,readArgs,gemServerAllowed,parseMcp,generate,appendHistory} from "./core.mjs";
const candidate=parts=>({candidates:[{finishReason:"STOP",content:{role:"model",parts}}]});
test("model cannot call writes even when server permits manual send",async()=>{
 assert.equal(gemServerAllowed("bale_send_approved"),true);
 assert.equal(gemServerAllowed("bale_reply_event"),false);
 assert.throws(()=>readArgs("bale_send_approved",{}),/DENIED/);
 let called=false;
 await assert.rejects(chatTurn({prompt:"hello",generateModel:async()=>candidate([{functionCall:{name:"bale_send_approved",args:{}}}]),approveRead:async()=>true,callRead:async()=>{called=true;}}),/DENIED/);
 assert.equal(called,false);
});
test("bounds history reads and rejects unknown arguments",()=>{
 assert.deepEqual(readArgs("bale_read_recent",{alias:"school"}),{alias:"school",limit:10});
 assert.throws(()=>readArgs("bale_read_recent",{alias:"school",limit:21}));
 assert.throws(()=>readArgs("bale_status",{extra:true}));
});
test("declined disclosure performs no Bale read",async()=>{
 let called=false;
 await assert.rejects(chatTurn({prompt:"summarize",generateModel:async()=>candidate([{functionCall:{name:"bale_read_recent",args:{alias:"school"}}}]),approveRead:async()=>false,callRead:async()=>{called=true;}}),/DECLINED/);
 assert.equal(called,false);
});
test("passes full signed model parts and matching function response",async()=>{
 const part={functionCall:{id:"call1",name:"bale_status",args:{}},thoughtSignature:"opaque"};
 let n=0;
 const r=await chatTurn({prompt:"status",generateModel:async contents=>{
  if(n++===0)return candidate([part]);
  assert.deepEqual(contents[1].parts,[part]);
  assert.equal(contents[2].parts[0].functionResponse.id,"call1");
  return candidate([{text:"OK"}]);
 },approveRead:async()=>true,callRead:async()=>({open:false})});
 assert.equal(r.text,"OK");
});
test("quota failure stops without retry",async()=>{
 let requests=0;
 await assert.rejects(generate({key:"fake",model:"gemini-3.5-flash-lite",contents:[],fetcher:async(url,options)=>{
  requests++;assert.ok(!url.includes("fake"));assert.equal(options.headers["x-goog-api-key"],"fake");
  return {ok:false,status:429};
 }}),/429_QUOTA/);
 assert.equal(requests,1);
});
test("tool errors stop the turn and history stays bounded",()=>{
 assert.throws(()=>parseMcp({isError:true,content:[{type:"text",text:'{"error":"BALE_RECONNECT_BACKOFF"}'}]}),/BALE_RECONNECT_BACKOFF/);
 assert.equal(appendHistory([[1],[2],[3],[4]],[5]).length,4);
});
test("multiple calls exceeding the budget never execute",async()=>{
 let reads=0;
 await assert.rejects(chatTurn({prompt:"status",generateModel:async()=>candidate(Array.from({length:3},()=>({functionCall:{name:"bale_status",args:{}}}))),approveRead:async()=>true,callRead:async()=>{reads++;}}),/BUDGET/);
 assert.equal(reads,0);
});
