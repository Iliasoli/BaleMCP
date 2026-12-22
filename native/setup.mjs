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
 s=extend(s,"Message","  NativeLongText long_text_message = 30;\n  NativePoll poll_message = 29;\n  NativeEmpty animated_sticker_message = 24;","NativeLongText long_text_message");
 if(!s.includes("message NativeLongText {"))s+="\nmessage NativeLongText { string text = 1; }\nmessage NativePoll { string question = 1; }\nmessage NativeEmpty {}\n";
 s=s.replace("message NativePoll { string question = 1; }","message NativePoll { string question = 1; repeated NativePollOption options = 2; bool is_anonymous = 3; int32 type = 4; NativePollResult result = 5; int64 poll_id = 6; }");
 if(!s.includes("message NativePollOption {"))s+="\nmessage NativePollOption { int32 id = 1; string text = 2; }\nmessage NativePollOptionResult { int32 option_id = 1; int32 votes_count = 2; }\nmessage NativePollResult { repeated NativePollOptionResult option_results = 1; repeated int64 chosen_option_ids = 3; bool is_closed = 4; int64 poll_id = 5; int32 voters_count = 6; }\n";
 if(!s.includes("message NativeReaction {"))s+="\nmessage NativeReaction {\n  repeated int32 users = 1;\n  string code = 2;\n  Int64Value cardinality = 3;\n}\n";
 if(!s.includes("message NativeQuoteReference {"))s+="\nmessage NativeQuoteReference {\n  Peer peer = 1;\n  int64 rid = 2;\n  Int64Value date = 3;\n  Int64Value seq = 4;\n}\n";
 s=s.replace("repeated int64 views = 2;","Int64Value views = 2;");
 return s;
});
patch("request.proto",s=>s.replace("struct.InfoMessage reply_to = 5;","struct.NativeQuoteReference reply_to = 5;").replace("struct.Peer ex_peer = 6;","struct.ExPeer ex_peer = 6;"));
patch("response.proto",s=>extend(s,"LoadHistory","  repeated struct.User users = 2;\n  repeated struct.UserOutPeer user_peers = 3;\n  repeated struct.Group groups = 4;\n  repeated struct.GroupOutPeer group_peers = 5;","struct.User users"));
patch("request.proto",s=>s.includes("message NativeLoadGroups {")?s:s+"\nmessage NativeLoadGroups { repeated struct.GroupOutPeer peers = 1; }\n");
patch("response.proto",s=>s.includes("message NativeLoadGroups {")?s:s+"\nmessage NativeLoadGroups { repeated struct.Group groups = 1; }\n");
patch("request.proto",s=>s.includes("message NativeCreatePoll {")?s:s+"\nmessage NativeCreatePoll { struct.NativePoll poll_message = 1; int64 create_at = 2; struct.ExPeer expeer = 3; }\nmessage NativePollById { int64 poll_id = 1; }\nmessage NativeVote { int64 poll_id = 1; int64 is_retract = 2; int64 vote_at = 3; repeated int64 option_ids = 4; }\n");
patch("response.proto",s=>s.includes("message NativeCreatePoll {")?s:s+"\nmessage NativeCreatePoll { int64 poll_id = 1; }\nmessage NativeFullPollResult { repeated struct.NativePollOptionResult full_poll_result = 1; }\nmessage NativeVote { struct.NativePollResult poll_result = 1; }\n");
// Decode only the metadata needed by MCP; skip unrelated nested members,
// avatar, permissions and pinned-message fields on the wire.
patch("struct.proto",s=>s.includes("message NativeGroupSummary {")?s:s+"\nmessage NativeGroupSummary { int32 id = 1; string title = 3; BoolValue is_member = 8; Int32Value members_count = 10; StringValue about = 16; repeated string available_reactions = 24; }\nmessage NativeBasicGroupSummary { int32 id = 1; string title = 3; BoolValue is_member = 5; BoolValue can_send_message = 16; Int32Value members_count = 20; repeated string available_reactions = 33; }\n");
patch("response.proto",s=>s.includes("message NativeGroupSummary {")?s:s+"\nmessage NativeGroupSummary { struct.NativeGroupSummary full_group = 1; }\nmessage NativeBasicGroupSummary { repeated struct.NativeBasicGroupSummary groups = 1; }\n");
patch("struct.proto",s=>s.includes("message NativeGroupMemberLookup {")?s:s+"\nmessage NativeGroupMemberRole { int32 uid = 1; BoolValue is_admin = 4; }\nmessage NativeGroupMemberLookup { int32 id = 1; int32 owner_uid = 5; BoolValue is_member = 8; repeated NativeGroupMemberRole members = 17; }\n");
patch("response.proto",s=>s.includes("message NativeGroupMemberLookup {")?s:s+"\nmessage NativeGroupMemberLookup { struct.NativeGroupMemberLookup full_group = 1; }\n");
// Correct the pinned SDK's unary gRPC-Web data/trailer frame parsing.
// Original helper accidentally included trailer-frame bytes in the protobuf.
{
 const p=join(root,"src","core","grpc.ts");
 let source=readFileSync(p,"utf8");
 const start=source.indexOf("function cleanGrpcBody(");
 const end=source.indexOf("function headerValue(",start);
 if(start<0||end<0)throw new Error("Missing pinned gRPC parser");
 const from=source.slice(start-7,start)==="export "?start-7:start;
 source=source.slice(0,from)+"export function cleanGrpcBody(content: Uint8Array): Buffer {\n  const body = Buffer.from(content);\n  let offset = 0;\n  let data: Buffer | undefined;\n  let status: number | undefined;\n  let message = \"\";\n  while (offset < body.length) {\n    if (offset + 5 > body.length) throw new BaleRpcError(-1, \"GRPC_FRAME_INVALID\");\n    const flag = body.readUInt8(offset);\n    const length = body.readUInt32BE(offset + 1);\n    offset += 5;\n    if (length > body.length - offset) throw new BaleRpcError(-1, \"GRPC_FRAME_INVALID\");\n    const frame = body.subarray(offset, offset + length);\n    offset += length;\n    if (flag === 0) {\n      if (data !== undefined) throw new BaleRpcError(-1, \"GRPC_FRAME_INVALID\");\n      data = frame;\n    } else if (flag === 0x80) {\n      for (const line of frame.toString(\"utf8\").split(/\\r?\\n/)) {\n        const sep = line.indexOf(\":\");\n        if (sep < 0) continue;\n        const key = line.slice(0, sep).trim().toLowerCase();\n        const value = line.slice(sep + 1).trim();\n        if (key === \"grpc-status\") {\n          if (!/^\\d+$/.test(value)) throw new BaleRpcError(-1, \"GRPC_FRAME_INVALID\");\n          status = Number(value);\n        }\n        if (key === \"grpc-message\") message = value;\n      }\n    } else if (flag === 1 || flag === 0x81) {\n      throw new BaleRpcError(-1, \"GRPC_COMPRESSED_FRAME_UNSUPPORTED\");\n    } else {\n      throw new BaleRpcError(-1, \"GRPC_FRAME_INVALID\");\n    }\n  }\n  if (status !== undefined && status !== 0) throw new BaleRpcError(status, message || \"RPC_REJECTED\");\n  if (data === undefined && status !== 0) throw new BaleRpcError(-1, \"GRPC_FRAME_INVALID\");\n  return data ?? Buffer.alloc(0);\n}\n\n"+source.slice(end);
 if(!source.includes('"x-grpc-web": "1"'))source=source.replace('"content-type": "application/grpc-web+proto",','"content-type": "application/grpc-web+proto",\n      "x-grpc-web": "1",');
 writeFileSync(p,source);
}
run("npm",["ci","--no-audit","--no-fund"],root);
run("npm",["run","build"],root);
console.log("Pinned BaleJS transport built. Run npm test, then node server.mjs --enroll.");
