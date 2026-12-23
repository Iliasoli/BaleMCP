import test from "node:test";
import assert from "node:assert/strict";
import {bindTextRevision,reviewReplyRevision,MAX_EDIT_REFRESHES} from "../event-revision.mjs";
import {authorizeEventReply,checkAutoBudget,autoFailureNeedsBackoff,AUTO_TTL} from "../auto-reply.mjs";
const now=1797924000000;
const policy={owner:"10",groupId:"100",alias:"school",send:true,autoReplies:true,eventMonitor:true,eventCallbackHost:"receiver.example.com"};
const row=(text="dot Original")=>({rid:"5",date:now,sender_uid:20,message:{text_message:{text}}});
function fixture(original=row(),trigger="name"){
 const event={eventId:"evt_test",name:"bale.message.created",data:{alias:"school",messageRef:"5|"+now,text:original.message.text_message.text.slice(0,2000),replyTrigger:trigger}};
 bindTextRevision(event,original,policy);
 const review=(patch={})=>reviewReplyRevision({policy,event,delivered:true,row:original,now,...patch});
 return {event,review};
}
test("unchanged events remain compatible with older tasks and no revision",()=>{
 const {event,review}=fixture();assert.equal(review().event,event);
 assert.throws(()=>review({revision:"unexpected"}),/EVENT_REVISION_INVALID/);
 assert.equal(JSON.stringify(event).includes("originalTextRevision"),false);
 assert.equal(JSON.stringify(event).includes("originalSender"),false);
});
test("edited message returns new text without a send, then only its matching revision authorizes a fresh reply",()=>{
 const {event,review}=fixture();const revised=row("dot Edited question");
 const x=review({row:revised}).recovery;
 assert.equal(x.error,"EVENT_CONTENT_CHANGED");assert.equal(x.sent,false);assert.equal(x.writeAttempted,false);
 assert.equal(x.currentText,"dot Edited question");assert.equal(x.refreshNumber,1);
 assert.equal(event.data.text,"dot Original");assert.equal(JSON.stringify(event).includes(x.revision),false);
 const ok=review({row:revised,revision:x.revision});assert.equal(ok.recovered,true);
 assert.equal(authorizeEventReply({policy,event:ok.event,delivered:true,row:revised,text:"New answer",now}).text,"🤖 پاسخ خودکار: New answer");
 assert.throws(()=>authorizeEventReply({policy,event,delivered:true,row:revised,text:"Old answer",now}),/EVENT_CONTENT_CHANGED/);
 assert.throws(()=>checkAutoBudget([{at:now,autoEventHash:"same"}],"same",now),/EVENT_ALREADY_ANSWERED/);
 assert.equal(autoFailureNeedsBackoff("EVENT_CONTENT_CHANGED"),false);
});
test("second edit invalidates older token and third refresh fails closed",()=>{
 const {review}=fixture();const a=review({row:row("dot edit one")}).recovery;
 const b=review({row:row("dot edit two"),revision:a.revision}).recovery;
 assert.equal(b.refreshNumber,MAX_EDIT_REFRESHES);assert.notEqual(a.revision,b.revision);
 assert.throws(()=>review({row:row("dot edit two"),revision:a.revision}),/EVENT_EDIT_REFRESH_LIMIT/);
 assert.equal(review({row:row("dot edit two"),revision:b.revision}).recovered,true);
 assert.throws(()=>review({row:row("dot edit three"),revision:b.revision}),/EVENT_EDIT_REFRESH_LIMIT/);
});
test("restoring original text does not bypass an already issued revision",()=>{
 const {review}=fixture();const a=review({row:row("dot edit")}).recovery;
 const b=review({row:row(),revision:a.revision}).recovery;
 assert.notEqual(a.revision,b.revision);assert.equal(b.currentText,"dot Original");
 assert.equal(review({row:row(),revision:b.revision}).recovered,true);
});
test("edits never grant new authority and expired or mismatched events fail closed",()=>{
 const {review}=fixture();
 for(const patch of [{delivered:false},{now:now+AUTO_TTL+1},{row:row("not addressed")},{row:{...row("dot edited"),sender_uid:21}},{row:{...row("dot edited"),rid:"6"}},{policy:{...policy,autoReplies:false}}])assert.throws(()=>review(patch));
 const unaddressed=fixture(row("ordinary"),"none");
 assert.throws(()=>unaddressed.review({row:row("dot newly addressed")}),/AUTO_REPLY_NOT_ADDRESSED/);
});
test("replies to the account can recover an edited message only with a fresh exact quote",()=>{
 const original={...row("Original"),quoted_message:{quoted_peer:{type:2,id:100},message_id:{value:"8"},message_date:now-1}};
 const {review}=fixture(original,"reply_to_account");const edited={...original,message:{text_message:{text:"Edited"}}};
 const quotedRow={rid:"8",date:now-1,sender_uid:10};
 const a=review({row:edited,quotedRow}).recovery;assert.equal(a.replyTrigger,"reply_to_account");
 assert.throws(()=>review({row:edited,revision:a.revision}),/AUTO_REPLY_NOT_ADDRESSED/);
 assert.equal(review({row:edited,quotedRow,revision:a.revision}).recovered,true);
});
test("changed images and oversized changed text do not use text recovery",()=>{
 const {event,review}=fixture();
 assert.throws(()=>review({row:row("dot "+"x".repeat(2001))}),/EVENT_CONTENT_CHANGED/);
 event.data.image={mimeType:"image/jpeg",sizeBytes:30};
 assert.throws(()=>review({revision:"fake"}),/EVENT_REVISION_INVALID/);
 assert.equal(review().event,event);
});
