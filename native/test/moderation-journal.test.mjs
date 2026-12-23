import test from "node:test";
import assert from "node:assert/strict";
import {allowModerationRepeat,markModerationVerified} from "../moderation-journal.mjs";
const hash="a".repeat(64), remove={userId:"20"},edit={kind:"edit",messageRef:"1|1000",text:"hello"};
test("verified removal can be newly approved if fresh membership recheck succeeds",()=>{
 const e={hash};assert.equal(allowModerationRepeat([],hash,"remove_member",remove),true);
 assert.equal(allowModerationRepeat([e],hash,"remove_member",remove),false);
 assert.equal(markModerationVerified(e,"remove_member",remove,{status:"removal_verified",userId:"20",verification:"absent_from_returned_complete_roster"}),true);
 assert.equal(allowModerationRepeat([e],hash,"remove_member",remove),true);
 assert.equal(allowModerationRepeat([e,{hash}],hash,"remove_member",remove),false);
});
test("partial, unknown, mismatched and legacy removals remain blocked",()=>{
 for(const r of [{status:"delivery_unknown",userId:"20"},{status:"removal_acknowledged",userId:"20"},{status:"removal_verified",userId:"21",verification:"absent_from_returned_complete_roster"},{status:"removal_verified",userId:"20"}]){
  const e={hash};assert.equal(markModerationVerified(e,"remove_member",remove,r),false);assert.equal(allowModerationRepeat([e],hash,"remove_member",remove),false);
 }
});
test("verified edit may be repeated after fresh changed-text review; other writes remain protected",()=>{
 const e={hash};assert.equal(markModerationVerified(e,"message_change",edit,{status:"edit_verified",messageRef:edit.messageRef}),true);
 assert.equal(allowModerationRepeat([e],hash,"message_change",edit),true);
 for(const kind of ["delete","pin","unpin"])assert.equal(allowModerationRepeat([e],hash,"message_change",{kind}),false);
 for(const kind of ["send","queue_item","action","mentions","poll"])assert.equal(allowModerationRepeat([e],hash,kind,{}),false);
 assert.equal(markModerationVerified({hash},"message_change",edit,{status:"edit_verified",messageRef:"2|1000"}),false);
});
