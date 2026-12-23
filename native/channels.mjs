import {id,requireThat} from "./policy.mjs";
export const MAX_CHANNELS=20;
export const channelList=policy=>policy.channels??(policy.channel?[{...policy.channel,events:true}]:[]);
export const channelFor=(policy,alias)=>channelList(policy).find(c=>c.alias===alias);
export function normalizeChannels(policy,aliasPattern){
 const list=channelList(policy);
 requireThat(Array.isArray(list)&&list.length<=MAX_CHANNELS&&!(policy.channel&&policy.channels!==undefined),"INVALID_CHANNEL_POLICY");
 const ids=new Set(),aliases=new Set([policy.alias]);
 const result=list.map(c=>{
  requireThat(c&&typeof c==="object"&&!Array.isArray(c)&&Object.keys(c).every(k=>["id","alias","images","events","gifs"].includes(k))&&typeof c.alias==="string"&&new RegExp(aliasPattern).test(c.alias)&&!aliases.has(c.alias),"INVALID_CHANNEL_POLICY");
  const peer=id(c.id);
  requireThat(peer!==policy.groupId&&!ids.has(peer)&&(c.images===undefined||typeof c.images==="boolean")&&(c.events===undefined||typeof c.events==="boolean")&&(c.gifs===undefined||typeof c.gifs==="boolean"),"INVALID_CHANNEL_POLICY");
  ids.add(peer);aliases.add(c.alias);
  return {id:peer,alias:c.alias,events:c.events===true,images:c.events===true&&c.images===true,...(c.events===true&&c.images===true&&c.gifs===true?{gifs:true}:{})};
 });
 policy.channels=result;delete policy.channel;
 return result;
}
