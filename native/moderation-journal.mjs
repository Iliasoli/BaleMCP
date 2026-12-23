// Only completed, positively verified repeatable moderation operations qualify.
// Callers MUST freshly verify the target and consume a new exact approved draft.
// Old journal entries and unknown or partial results fail closed.
function expected(kind,value){
 if(kind==="remove_member")return "removal_verified";
 if(kind==="message_change"&&value?.kind==="edit")return "edit_verified";
 return null;
}
export function allowModerationRepeat(journal,hash,kind,value){
 const prior=journal.filter(e=>e.hash===hash);
 if(!prior.length)return true;
 const status=expected(kind,value);
 return status!==null&&prior.every(e=>e.moderationVerified===status);
}
export function markModerationVerified(entry,kind,value,result){
 const status=expected(kind,value);
 if(!entry||!status||result?.status!==status)return false;
 if(kind==="remove_member"&&(result.userId!==value.userId||result.verification!=="absent_from_returned_complete_roster"))return false;
 if(kind==="message_change"&&result.messageRef!==value.messageRef)return false;
 entry.moderationVerified=status;
 return true;
}
