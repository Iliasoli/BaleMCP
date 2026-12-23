// One bounded FIFO and rolling request budget per native session.
// Only actual upstream RPC attempts consume budget; no retries here.
export class RpcLimiter{
 constructor({now=Date.now,gapMs=750,windowMs=60000,maxRequests=30,maxPending=32,sleep=ms=>new Promise(r=>setTimeout(r,ms))}={}){
  this.now=now;this.gapMs=gapMs;this.windowMs=windowMs;this.maxRequests=maxRequests;this.maxPending=maxPending;this.sleep=sleep;this.tail=Promise.resolve();this.pending=0;this.attempts=[];this.lastAt=null;this.denied=0;
 }
 prune(){const cutoff=this.now()-this.windowMs;while(this.attempts.length&&this.attempts[0]<=cutoff)this.attempts.shift();}
 retryAt(){this.prune();return this.maxRequests>0&&this.attempts.length>=this.maxRequests?this.attempts[0]+this.windowMs:0;}
 check(error){if(this.retryAt()>this.now()){this.denied++;throw error("BALE_LOCAL_RPC_BUDGET");}}
 run(work,error){
  if(this.pending>=this.maxPending){this.denied++;return Promise.reject(error("BALE_LOCAL_RPC_BUSY"));}
  this.pending++;
  const task=this.tail.then(()=>work());
  this.tail=task.then(()=>{},()=>{});
  return task.finally(()=>{this.pending--;});
 }
 async beforeAttempt(checkConnection,error){
  checkConnection();this.check(error);
  const wait=this.lastAt===null?0:this.gapMs-(this.now()-this.lastAt);
  if(wait>0)await this.sleep(wait);
  checkConnection();this.check(error);
 }
 markAttempt(){this.prune();this.lastAt=this.now();if(this.maxRequests>0)this.attempts.push(this.lastAt);}
 status(){const retryAt=this.retryAt();return {gapMs:this.gapMs,windowMs:this.windowMs,maxRequests:this.maxRequests,used:this.attempts.length,pending:this.pending,denied:this.denied,retryAt:retryAt>this.now()?new Date(retryAt).toISOString():null};}
}
