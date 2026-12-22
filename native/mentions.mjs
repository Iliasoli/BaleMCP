import {id,textValue,requireThat} from "./policy.mjs";
const unique=values=>[...new Set(values.map(id))].sort();
export function mentionAction(text,roster,owner,selected){
 const visible=unique(roster.members.map(m=>m.userId)).filter(x=>x!==owner);
 const all=selected===undefined;
 requireThat(all||Array.isArray(selected)&&selected.length>=1&&selected.length<=200,"INVALID_MENTION_TARGETS");
 const targets=all?visible:unique(selected);
 requireThat(targets.length>=1&&targets.length<=200&&targets.every(x=>visible.includes(x)),"MENTION_TARGET_NOT_VISIBLE_MEMBER");
 return {text:textValue(text),userIds:targets,scope:all?"all_visible":"selected",partial:roster.partial!==false};
}
export function canonicalMention(a){
 requireThat(a&&typeof a==="object"&&!Array.isArray(a)&&Object.keys(a).length===4&&Array.isArray(a.userIds)&&a.userIds.length>=1&&a.userIds.length<=200&&["all_visible","selected"].includes(a.scope)&&typeof a.partial==="boolean","INVALID_MENTION_ACTION");
 const userIds=unique(a.userIds);requireThat(userIds.length===a.userIds.length,"INVALID_MENTION_TARGETS");
 return {text:textValue(a.text),userIds,scope:a.scope,partial:a.partial};
}
export function recheckMention(action,roster,owner){
 const fresh=mentionAction(action.text,roster,owner,action.scope==="selected"?action.userIds:undefined);
 requireThat(JSON.stringify(fresh)===JSON.stringify(action),"MENTION_ROSTER_CHANGED");
}
export function mentionMatches(row,expected){
 try{const actual=row.message?.text_message?.mentions;if(!Array.isArray(actual))return false;
 return JSON.stringify(unique(actual))===JSON.stringify(unique(expected));}catch{return false;}
}
