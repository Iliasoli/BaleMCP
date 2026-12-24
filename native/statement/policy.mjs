// First-start permission transaction. Never modifies original policy before confirmation.
const READ=new Set(["bale_status","bale_approved_chats","bale_group_info","bale_read_messages","bale_read_pinned","bale_members","bale_message_analysis","bale_poll_details","bale_message_details","bale_moderation_status","bale_queue_status"]);
export const statementReadAllowed=name=>READ.has(name);
const flags=[
 ["send","Approved group messages, replies and reactions",[]],
 ["swa","Explicit human SWA text sends",["send"]],
 ["swaReplies","Explicit human SWA exact replies",["send","swa"]],
 ["queue","Reviewed finite send/delete batches",["send"]],
 ["messageTools","Reviewed edits, pins and message changes",["send"]],
 ["moderation","Individually approved member removal / moderation",["send"]],
 ["rangeDelete","Reviewed frozen ranges (up to 300 messages)",["send","queue","messageTools","moderation"]],
 ["polls","Reviewed poll writes",["send"]],
 ["eventMonitor","Incoming group event monitor",[]],
 ["eventImages","Incoming image retrieval / participant consent",["eventMonitor","eventCallbackHost"]],
 ["eventGifs","GIF previews including unaddressed GIFs / participant consent",["eventImages"]],
 ["autoReplies","Addressed group automatic replies only / trusted host task",["send","eventMonitor","eventCallbackHost"]],
 ["autoImageReplies","Automatic text replies to retrieved addressed images",["autoReplies","eventImages"]]
];
export function normalizeStatement(p){
 const next=structuredClone(p);
 if(!next.eventMonitor)next.eventCallbackHost=null;
 for(const [key,,deps] of flags)next[key]=next[key]===true&&deps.every(dep=>!!next[dep]);
 next.channels=(next.channels??[]).map(c=>({...c,events:!!(next.eventMonitor&&next.eventCallbackHost&&c.events),images:!!(next.eventMonitor&&next.eventCallbackHost&&c.events&&c.images),gifs:!!(next.eventMonitor&&next.eventCallbackHost&&c.events&&c.images&&c.gifs)}));
 return next;
}
export async function statementWizard({policy,ask,print,validHost,verifyGroup,verifyChannel,listChannels,verifyNewChannel,listPrivate,maxChannels=20,maxPrivate=5}){

 const p=structuredClone(policy);
 p.channels??=[];p.privateChats??=[];
 const newVerified=new Set();
 const yes=async(label,old=false)=>{
  while(true){const v=(await ask(label+" ["+(old?"Y/n":"y/N")+"]: ")).trim().toLowerCase();
   if(!v)return !!old;if(v==="y"||v==="yes")return true;if(v==="n"||v==="no")return false;print("Enter y or n.");}
 };
 print("\n╭──────────────────────────────────────────╮\n│ BALE MCP  /  V1 STATEMENT  /  PERMISSIONS │\n╰──────────────────────────────────────────╯");
 print("Group: "+p.alias+"  |  Channels: "+(p.channels??[]).map(c=>c.alias).join(", "));
 print("Choose each permission in this session. Existing choices are defaults. Writes keep exact native approvals, quotas, deduplication and cooldowns. Channels and private chats stay read-only.");
 await verifyGroup();
 const safeTitle=s=>String(s??"").replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,"?");
 const uniqueAlias=alias=>/^[a-z][a-z0-9_-]{0,31}$/.test(alias)&&alias!==p.alias&&![...p.channels,...p.privateChats].some(c=>c.alias===alias);
 const choose=async(candidates,kind)=>{
  if(!candidates.length){print("No additional verified "+kind+" candidates.");return null;}
  candidates.forEach((c,i)=>print("  "+(i+1)+". "+safeTitle(c.title)));
  const v=(await ask("Select "+kind+" number, or blank to finish: ")).trim();
  if(!v)return null;
  const n=Number(v);if(!Number.isInteger(n)||n<1||n>candidates.length)throw Error("INVALID_SELECTION");
  const alias=(await ask("Unique alias for this source: ")).trim();
  if(!uniqueAlias(alias))throw Error("INVALID_ALIAS");
  if(!await yes("Authorize read-only AI access to this source; confirm permission to share its content"))return null;
  return {candidate:candidates[n-1],alias};
 };
 if(listChannels&&verifyNewChannel&&p.channels.length<maxChannels&&await yes("Add channels during this setup")){
  const candidates=(await listChannels()).filter(c=>String(c.id)!==String(p.groupId)&&!p.channels.some(x=>x.id===String(c.id)));
  while(p.channels.length<maxChannels&&candidates.length){
   const selected=await choose(candidates,"channel");if(!selected)break;
   const verified=await verifyNewChannel(selected.candidate);
   p.channels.push({id:String(verified.id),alias:selected.alias,events:false,images:false});newVerified.add(selected.alias);
   candidates.splice(candidates.indexOf(selected.candidate),1);
  }
 }
 for(const [key,label,deps] of flags){
  if(deps.some(d=>!p[d])){p[key]=false;print("  - "+label+" (prerequisite disabled)");continue;}
  p[key]=await yes("  "+label,p[key]===true);
  if(key==="eventMonitor"){
   if(p.eventMonitor){
    const current=p.eventCallbackHost??"";
    const host=(await ask("Trusted HTTPS callback hostname; blank keeps current ("+(current||"none")+"), '-' clears: ")).trim().toLowerCase();
    if(host==="-")p.eventCallbackHost=null;
    else if(host){if(!validHost(host))throw Error("INVALID_CALLBACK_HOST");p.eventCallbackHost=host;}
   }else p.eventCallbackHost=null;
  }
 }
 for(const c of p.channels??[]){
  print("\nChannel "+c.alias+" (manual read-only access remains; no channel replies)");
  c.events=!!(p.eventMonitor&&p.eventCallbackHost)&&await yes("  Notify on new posts / consent to share with callback",c.events);
  if(c.events&&!newVerified.has(c.alias))await verifyChannel(c.alias);
  c.images=c.events&&await yes("  Permit image retrieval / participant consent",c.images);
  c.gifs=c.images&&await yes("  Permit GIF previews / participant consent",c.gifs);
 }
 if(p.eventMonitor&&p.eventCallbackHost&&listPrivate){
  for(const old of [...p.privateChats])if(!await yes("Keep read-only incoming private events for "+old.alias,true))p.privateChats=p.privateChats.filter(x=>x.alias!==old.alias);
  if(p.privateChats.length<maxPrivate&&await yes("Add individually consented private event sources")){
   const candidates=(await listPrivate()).filter(c=>c.peerType===1&&String(c.id)!==String(p.owner)&&!p.privateChats.some(x=>x.id===String(c.id)));
   while(p.privateChats.length<maxPrivate&&candidates.length){
    const selected=await choose(candidates,"private conversation");if(!selected)break;
    p.privateChats.push({id:String(selected.candidate.id),alias:selected.alias});candidates.splice(candidates.indexOf(selected.candidate),1);
   }
  }
 }
 if(p.send){const v=(await ask("Manual write spacing, 5–30 seconds ["+(p.writeSeconds??30)+"]: ")).trim();
  if(v){const n=Number(v);if(!Number.isInteger(n)||n<5||n>30)throw Error("INVALID_WRITE_INTERVAL");p.writeSeconds=n;}}
 const next=normalizeStatement(p);
 print("\nReview configuration (no credentials displayed):\n"+JSON.stringify({group:p.alias,permissions:Object.fromEntries(flags.map(([k])=>[k,next[k]])),callbackHost:next.eventCallbackHost??null,writeSeconds:next.writeSeconds??30,channels:next.channels.map(({alias,events,images,gifs})=>({alias,events,images,gifs})),privateAliases:(p.privateChats??[]).map(x=>x.alias)},null,2));
 print("Enabling AI access requires authorization to share the selected content. Local opt-ins do not replace per-action approvals. Private conversations remain incoming-event-only, without writes or history.");
 return (await ask("Type APPLY STATEMENT to save this complete selection: "))==="APPLY STATEMENT"?next:null;
}
