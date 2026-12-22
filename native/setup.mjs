import {spawnSync} from "node:child_process";
import {existsSync, mkdirSync, readFileSync, writeFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {join} from "node:path";
const home=fileURLToPath(new URL(".",import.meta.url));
const root=join(home,".sdk","balejs");
const commit="c288e695f4f1fd4229b05a1a582c8b86e7ad8157";
function run(cmd,args,cwd=home,capture=false){
 const r=spawnSync(cmd,args,{cwd,encoding:"utf8",stdio:capture?["ignore","pipe","inherit"]:"inherit",shell:process.platform==="win32"&&cmd==="npm"});
 if(r.status!==0) throw new Error("setup command failed: "+cmd);
 return r.stdout?.trim();
}
mkdirSync(join(home,".sdk"),{recursive:true});
if(!existsSync(join(root,".git"))){
 run("git",["clone","https://github.com/Zellias/balejs.git",root]);
 run("git",["checkout","--detach",commit],root);
}
if(run("git",["rev-parse","HEAD"],root,true)!==commit) throw new Error("Unexpected SDK revision; use a clean .sdk directory.");
// Extend the pinned schema with fields from the Bale wire protocol.
// These are deliberately scoped to the types used by this application.
const dir=join(root,"src","proto");
function patch(file,transform){
 const p=join(dir,file), original=readFileSync(p,"utf8");
 const changed=transform(original);
 if(original!==changed)writeFileSync(p,changed);
}
function extend(s,name,extra,marker){
 const re=new RegExp("message "+name+" \\{[\\s\\S]*?\\n\\}");
 const m=s.match(re);if(!m)throw new Error("Missing schema "+name);
 if(m[0].includes(marker))return s;
 return s.replace(re,m[0].slice(0,-1)+extra+"\n}");
}
patch("struct.proto",s=>{
 s=extend(s,"Peer","  int64 access_hash = 3;","access_hash = 3");
 s=extend(s,"Group","  int64 access_hash = 2;\n  BoolValue is_member = 5;\n  BoolValue can_send_message = 16;\n  ExInfo ex_info = 37;","ex_info = 37");
 s=s.replace("int32 members_count = 20;","Int32Value members_count = 20;");
 s=extend(s,"MessageContainer","  repeated NativeReaction reactions = 6;\n  Int64Value seq = 9;","NativeReaction reactions");
 if(!s.includes("message NativeReaction {"))s+="\nmessage NativeReaction {\n  repeated int32 users = 1;\n  string code = 2;\n  Int64Value cardinality = 3;\n}\n";
 if(!s.includes("message NativeQuoteReference {"))s+="\nmessage NativeQuoteReference {\n  Peer peer = 1;\n  int64 rid = 2;\n  Int64Value date = 3;\n  Int64Value seq = 4;\n}\n";
 s=s.replace("repeated int64 views = 2;","Int64Value views = 2;");
 return s;
});
patch("request.proto",s=>s.replace("struct.InfoMessage reply_to = 5;","struct.NativeQuoteReference reply_to = 5;").replace("struct.Peer ex_peer = 6;","struct.ExPeer ex_peer = 6;"));
patch("response.proto",s=>extend(s,"LoadHistory","  repeated struct.User users = 2;\n  repeated struct.UserOutPeer user_peers = 3;\n  repeated struct.Group groups = 4;\n  repeated struct.GroupOutPeer group_peers = 5;","struct.User users"));
run("npm",["ci","--no-audit","--no-fund"],root);
run("npm",["run","build"],root);
console.log("Pinned BaleJS transport built. Run npm test, then node server.mjs --enroll.");
