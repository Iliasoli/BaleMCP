import test from "node:test";
import assert from "node:assert/strict";
import {prepareRange,rangePage,deleteRangeItem} from "../delete-range.mjs";
import {WriteQueue} from "../write-queue.mjs";
import {refOf} from "../policy.mjs";
import {Backend} from "../backend.mjs";

const g={id:"100"},afterRef="1|1000";
const row=i=>({rid:String(i+1),date:1000+i*10,sender_uid:i%2?11:10,
 message:i?{text_message:{text:"test "+i}}:{poll_message:{question:"Choose"}}});
function fixture(count){
 const b=new Backend({}, {owner:"10",groupId:g.id,send:true,queue:true,moderation:true,messageTools:true,rangeDelete:true},class {});
 b.rows=Array.from({length:count+1},(_,i)=>row(i)).reverse();
 b.page=async(g,date,n)=>({rows:b.rows.filter(r=>r.date<date).slice(0,n),names:new Map()});
 b.roles=[{userId:"10",canDelete:true},{userId:"11",isAdmin:false}];
 b.groupMembers=async()=>({members:b.roles});
 b.writes=[];
 b.rpc=async(s,method,q,r,p)=>{
  assert.equal(method,"DeleteMessage");
  const ref=p.rids[0]+"|"+p.dates.dates[0];
  b.writes.push(ref);
  b.rows=b.rows.filter(r=>refOf(r)!==ref);
 };
 return b;
}
const preview=(b,options={})=>prepareRange(b,g,{afterRef,intervalSeconds:30,...options},10000);

test("300 messages after a poll run as one immutable job even at default pacing",async()=>{
 const b=fixture(300);
 const {summary,digests,entries,details}=await preview(b);
 assert.equal(summary.count,300);
 assert.equal(details.preserved.kind,"poll");
 assert.equal(details.otherMemberMessages,150);
 assert.equal(summary.throughRef,refOf(row(300)));
 assert.equal(rangePage(entries).nextOffset,20);
 assert.equal(rangePage(entries,280).nextOffset,null);
 assert.throws(()=>rangePage(entries,300));
 b.rows.unshift(row(301));
 let now=100000,reservations=0;
 const queue=new WriteQueue(()=>now);
 queue.startRange("batch","school",summary.intervalSeconds,digests);
 digests.clear();
 for(let i=0;i<300;i++){
  await queue.tick({enabled:true,journal:[],run:(j,item)=>deleteRangeItem(b,g,item.messageRef,j.digests.get(item.messageRef),()=>reservations++)});
  now+=30000;
 }
 assert.equal(queue.status().status,"completed");
 assert.equal(reservations,300);
 assert.deepEqual(b.writes,entries.map(e=>e.messageRef));
 assert.deepEqual(b.rows.map(refOf),[refOf(row(301)),afterRef]);
});

test("explicit lower boundary is kept and inclusive upper excludes newer rows",async()=>{
 const b=fixture(12);
 const result=await preview(b,{afterRef:refOf(row(4)),throughRef:refOf(row(7))});
 assert.deepEqual([...result.digests.keys()],[7,6,5].map(i=>refOf(row(i))));
 assert.equal(result.summary.count,3);
});
test("reject too many, reversed, missing, ambiguous or stalled boundaries without writing",async()=>{
 await assert.rejects(preview(fixture(301)),/RANGE_TOO_LARGE/);
 await assert.rejects(preview(fixture(0)),/RANGE_EMPTY/);
 await assert.rejects(preview(fixture(5),{afterRef:refOf(row(3)),throughRef:refOf(row(2))}),/INVALID_RANGE_ORDER/);
 await assert.rejects(preview(fixture(5),{throughRef:refOf(row(6))}),/BOUNDARY_NOT_FOUND/);
 const b=fixture(5);
 b.rows.push({...row(6),date:1000});
 await assert.rejects(preview(b),/START_AMBIGUOUS/);
 b.page=async()=>({rows:[row(4)]});
 await assert.rejects(preview(b),/PAGINATION_STALLED/);
 assert.equal(b.writes.length,0);
});
test("opt-in, permission, group, content and target role are checked again before each write",async()=>{
 const b=fixture(3);
 const {digests}=await preview(b);
 const ref=refOf(row(3));
 const run=(group=g)=>deleteRangeItem(b,group,ref,digests.get(ref),()=>assert.fail("reserved"));
 await assert.rejects(run({id:"200"}),/GROUP_NOT_APPROVED/);
 b.policy.rangeDelete=false;
 await assert.rejects(run(),/RANGE_DELETE_NOT_ENABLED/);
 await assert.rejects(preview(b),/RANGE_DELETE_NOT_ENABLED/);
 b.policy.rangeDelete=true;
 b.roles[0].canDelete=false;
 await assert.rejects(run(),/PERMISSION_UNVERIFIED/);
 b.roles[0].canDelete=true;
 for(const role of [true,null]){
  b.roles[1].isAdmin=role;
  await assert.rejects(preview(b),/TARGET_ROLE/);
  await assert.rejects(run(),/TARGET_ROLE/);
 }
 b.roles[1].isAdmin=false;
 b.rows[0].message.text_message.text="edited";
 await assert.rejects(run(),/DELETE_TARGET_CHANGED/);
 assert.equal(b.writes.length,0);
});
test("range role scan reaches later members and stops once required IDs are found",async()=>{
 const b=new Backend({}, {owner:"10",groupId:g.id},class {});
 let page=0;
 b.rpc=async(s,method)=>{
  assert.equal(method,"LoadMembers");
  return {members:Array.from({length:50},(_,i)=>({uid:50*page+i+1,is_admin:{value:false}})),next:Buffer.from(String(++page))};
 };
 const {members}=await b.groupMembers(g,1000,true,new Set(["10","255"]));
 assert.equal(page,6);
 assert.equal(members.find(m=>m.userId==="255").isAdmin,false);
 await assert.rejects(b.groupMembers(g,1000),/INVALID_LIMIT/);
});
