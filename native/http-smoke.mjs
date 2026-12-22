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
 if(names.length!==50||!names.includes("bale_read_event_image")||!names.includes("bale_guard_help")||!names.includes("bale_start_delete_range")||!names.includes("bale_prepare_bulk_delete")||!names.includes("bale_execute_message_change")||!names.includes("bale_pause_queue")||!names.includes("bale_prepare_remove_member")||!names.includes("bale_remove_member")||!names.includes("bale_prepare_queue")||!names.includes("bale_start_queue")||!names.includes("bale_queue_status")||!names.includes("bale_cancel_queue")||!names.includes("bale_prepare_mentions")||!names.includes("bale_send_mentions")||!names.includes("bale_group_members")||!names.includes("bale_event_status")||!names.includes("bale_recent_events")||!names.includes("bale_reply_event"))throw Error("Unexpected tool catalog");
 console.log("PASS: missing token denied; 50 tools listed");
 const status=await client.callTool({name:"bale_event_status",arguments:{}});
 console.log(status.content[0].text);
}finally{await client.close();}
