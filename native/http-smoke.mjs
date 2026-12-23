import {readFileSync} from "node:fs";
import {homedir} from "node:os";
import {join} from "node:path";
import {Client} from "@modelcontextprotocol/sdk/client/index.js";
import {StreamableHTTPClientTransport} from "@modelcontextprotocol/sdk/client/streamableHttp.js";
const token=readFileSync(join(homedir(),".balemcp-native","http-token"),"utf8").trim();
const url=new URL("http://127.0.0.1:18082/mcp");
const r=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:"{}"});
if(r.status!==401)throw Error("Expected unauthorized HTTP 401");
const client=new Client({name:"balemcp-http-smoke",version:"1.0.0"});
try{
 await client.connect(new StreamableHTTPClientTransport(url,{requestInit:{headers:{Authorization:"Bearer "+token}}}));
 const names=(await client.listTools()).tools.map(t=>t.name);
 if(names.length!==36||new Set(names).size!==36||!["bale_read_event_image","bale_guard_help","bale_start_delete_range","bale_execute_message_change","bale_prepare_remove_member","bale_remove_member","bale_prepare_queue","bale_start_queue","bale_queue_status","bale_queue_control","bale_prepare_mentions","bale_send_mentions","bale_members","bale_status","bale_read_messages","bale_message_swa","bale_message_analysis","bale_connection_control","bale_recent_events","bale_reply_event"].every(n=>names.includes(n))||["bale_event_status","bale_prepare_bulk_delete","bale_pause_queue","bale_send_swa"].some(n=>names.includes(n)))throw Error("Unexpected tool catalog");
 console.log("PASS: missing token denied; 36 tools listed");
 const status=await client.callTool({name:"bale_status",arguments:{mode:"events"}});
 console.log(status.content[0].text);
}finally{await client.close();}
