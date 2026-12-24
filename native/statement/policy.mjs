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
export async function statementWizard({policy,ask,print,validHost,verifyGroup,verifyChannel}){
 const p=structuredClone(policy);
 const yes=async(label,old=false)=>{
  while(true){const v=(await ask(label+" ["+(old?"Y/n":"y/N")+"]: ")).trim().toLowerCase();
   if(!v)return !!old;if(v==="y"||v==="yes")return true;if(v==="n"||v==="no")return false;print("Enter y or n.");}
 };
 print("\n╭──────────────────────────────────────────╮\n│ BALE MCP  /  V1 STATEMENT  /  PERMISSIONS │\n╰──────────────────────────────────────────╯");
 print("Group: "+p.alias+"  |  Channels: "+(p.channels??[]).map(c=>c.alias).join(", "));
 print("Choose each permission in this session. Existing choices are defaults. Writes keep exact native approvals, quotas, deduplication and cooldowns. Channels and private chats stay read-only.");
 await verifyGroup();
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
  if(c.events)await verifyChannel(c.alias);
  c.images=c.events&&await yes("  Permit image retrieval / participant consent",c.images);
  c.gifs=c.images&&await yes("  Permit GIF previews / participant consent",c.gifs);
 }
 if(p.send){const v=(await ask("Manual write spacing, 5–30 seconds ["+(p.writeSeconds??30)+"]: ")).trim();
  if(v){const n=Number(v);if(!Number.isInteger(n)||n<5||n>30)throw Error("INVALID_WRITE_INTERVAL");p.writeSeconds=n;}}
 const next=normalizeStatement(p);
 print("\nReview configuration (no credentials displayed):\n"+JSON.stringify({group:p.alias,permissions:Object.fromEntries(flags.map(([k])=>[k,next[k]])),callbackHost:next.eventCallbackHost??null,writeSeconds:next.writeSeconds??30,channels:next.channels.map(({alias,events,images,gifs})=>({alias,events,images,gifs})),privateAliases:(p.privateChats??[]).map(x=>x.alias)},null,2));
 print("Enabling AI access requires authorization to share the selected content. Local opt-ins do not replace per-action approvals. Existing unselected private chat enrollment is unchanged.");
 return (await ask("Type APPLY STATEMENT to save this complete selection: "))==="APPLY STATEMENT"?next:null;
}
