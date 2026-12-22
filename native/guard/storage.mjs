import {validNames} from "./mentions.mjs";
import {mkdirSync,lstatSync,readFileSync,writeFileSync,renameSync,unlinkSync,existsSync} from "node:fs";
import {join} from "node:path";
import {randomUUID} from "node:crypto";
import {emptyState} from "./commands.mjs";

function validate(state){
 const validTime=n=>Number.isSafeInteger(n)&&n>=0;
 if(!validTime(state?.offset)||(state.names!==undefined&&!validNames(state.names))||!(state.lockedAt===null||validTime(state.lockedAt))||
    !state.mutes||typeof state.mutes!=="object"||Array.isArray(state.mutes)||
    !Object.entries(state.mutes).every(([uid,m])=>/^[1-9]\d*$/.test(uid)&&validTime(m?.from)&&
     validTime(m.until)&&m.until>m.from&&m.until-m.from<=43200*60))
  throw Error("INVALID_GUARD_STATE");
 return state;
}

// Store enforcement state, local aliases and the update cursor, separate from the
// native session. One local consumer per bot, even across group changes.
export function openStorage(dir,botId,groupId){
 mkdirSync(dir,{mode:0o700,recursive:true});
 const info=lstatSync(dir);
 if(!info.isDirectory()||(process.platform!=="win32"&&(info.uid!==process.getuid()||(info.mode&0o077))))
  throw Error("UNSAFE_GUARD_DIRECTORY");
 const lock=join(dir,botId+".lock"),file=join(dir,botId+"-"+groupId+".json");
 writeFileSync(lock,String(process.pid),{flag:"wx",mode:0o600});
 const close=()=>unlinkSync(lock);
 try{
  if(existsSync(file)&&!lstatSync(file).isFile())throw Error("INVALID_GUARD_FILE");
  const state=existsSync(file)?validate(JSON.parse(readFileSync(file,"utf8"))):emptyState();
  function save(next){
   const temp=join(dir,randomUUID()+".tmp");
   try{
    writeFileSync(temp,JSON.stringify(validate(next)),{mode:0o600,flag:"wx"});
    renameSync(temp,file);
   }finally{if(existsSync(temp))unlinkSync(temp);}
  }
  return {state,save,close};
 }catch(e){close();throw e;}
}
