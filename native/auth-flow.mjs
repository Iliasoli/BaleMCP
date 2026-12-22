import {SafeError,requireThat} from "./policy.mjs";

// Accept Iranian domestic and international mobile notation. Normalize locally
// before transmitting, including Persian/Arabic digits. Never log the input.
export function normalizePhone(input){
 requireThat(typeof input==="string","INVALID_PHONE");
 let p=input.trim().replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-0x06f0)).replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-0x0660)).replace(/[\s()-]/g,"");
 if(/^09\d{9}$/.test(p))p="+98"+p.slice(1);
 else if(/^\+?9809\d{9}$/.test(p))p="+98"+p.replace(/^\+?980/,"");
 else if(/^0098/.test(p))p="+"+p.slice(2);
 else if(/^98\d{10}$/.test(p))p="+"+p;
 requireThat(/^\+[1-9]\d{7,14}$/.test(p),"INVALID_PHONE");
 if(p.startsWith("+98"))requireThat(/^\+989\d{9}$/.test(p),"INVALID_IRANIAN_MOBILE");
 return p;
}

// A successful StartPhoneAuth transaction is the prerequisite for submitting an
// OTP. The registration bit can be absent or false even when a login approval
// notification was sent. ValidateCode must still authenticate the user; this
// helper does not register accounts, mint credentials or bypass OTP.
export function authTransaction(response){
 const tx=response?.transaction_hash;
 requireThat(typeof tx==="string"&&tx.length>0,"BALE_AUTH_NO_TRANSACTION");
 return tx;
}
export function normalizeCode(input){
 return input.trim().replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-0x06f0)).replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-0x0660));
}
