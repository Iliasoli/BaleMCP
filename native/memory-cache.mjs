// Bounded in-process caches; no disk, credentials, or unapproved peer storage.
export const DIALOG_TTL_MS=120000, MESSAGE_TTL_MS=15000;
export class BoundedCache{
 constructor({now=Date.now,ttl=MESSAGE_TTL_MS,maxEntries=200,maxBytes=2*1024*1024}={}){
  this.now=now;this.ttl=ttl;this.maxEntries=maxEntries;this.maxBytes=maxBytes;this.entries=new Map();this.bytes=0;this.hits=0;this.misses=0;this.evictions=0;
 }
 remove(key){const e=this.entries.get(key);if(e){this.bytes-=e.bytes;this.entries.delete(key);}}
 prune(){for(const [key,e] of this.entries)if(e.expires<=this.now())this.remove(key);}
 get(key){this.prune();const e=this.entries.get(key);if(!e){this.misses++;return null;}this.hits++;return e.value;}
 set(key,value){
  this.prune();this.remove(key);
  let bytes;try{bytes=Buffer.byteLength(JSON.stringify(value,(_k,v)=>v instanceof Map?[...v]:typeof v==="bigint"?v.toString():v));}catch{return false;}
  if(!Number.isSafeInteger(bytes)||bytes>this.maxBytes)return false;
  this.entries.set(key,{value,bytes,expires:this.now()+this.ttl});this.bytes+=bytes;
  while(this.entries.size>this.maxEntries||this.bytes>this.maxBytes){this.remove(this.entries.keys().next().value);this.evictions++;}
  return true;
 }
 clear(){this.entries.clear();this.bytes=0;}
 status(){this.prune();return {entries:this.entries.size,estimatedBytes:this.bytes,hits:this.hits,misses:this.misses,evictions:this.evictions,ttlMs:this.ttl};}
}
