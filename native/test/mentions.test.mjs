import test from "node:test";
import assert from "node:assert/strict";
import {mentionAction,canonicalMention,recheckMention,mentionMatches} from "../mentions.mjs";
const roster={members:[{userId:"10"},{userId:"12"},{userId:"11"},{userId:"11"}],partial:true};
test("all visible mentions exclude self, deduplicate and disclose partial coverage",()=>{const a=mentionAction("Notice",roster,"10");assert.deepEqual(a,{text:"Notice",userIds:["11","12"],scope:"all_visible",partial:true});assert.deepEqual(canonicalMention(a),a);});
test("selected mention targets must be visible nonself members",()=>{assert.deepEqual(mentionAction("Hi",roster,"10",["12"]).userIds,["12"]);for(const ids of [["10"],["99"],[],null])assert.throws(()=>mentionAction("Hi",roster,"10",ids));});
test("changed roster or coverage requires new approval",()=>{const a=mentionAction("Notice",roster,"10");assert.doesNotThrow(()=>recheckMention(a,roster,"10"));assert.throws(()=>recheckMention(a,{...roster,partial:false},"10"));assert.throws(()=>recheckMention(a,{...roster,members:[{userId:"11"}]},"10"));});
test("mention metadata verified only for exact decoded user IDs",()=>{assert.equal(mentionMatches({message:{text_message:{mentions:["12","11"]}}},["11","12"]),true);assert.equal(mentionMatches({message:{text_message:{text:"Hi"}}},["11","12"]),false);assert.equal(mentionMatches({message:{text_message:{mentions:[11]}}},["11","12"]),false);});
