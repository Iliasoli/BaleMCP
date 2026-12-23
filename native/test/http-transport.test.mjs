import test from "node:test";
import assert from "node:assert/strict";
import {validToken,authorized,checkRequest,startHttp} from "../http-transport.mjs";
import {Server} from "@modelcontextprotocol/sdk/server/index.js";
import {Client} from "@modelcontextprotocol/sdk/client/index.js";
import {StreamableHTTPClientTransport} from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import {ListToolsRequestSchema,CallToolRequestSchema} from "@modelcontextprotocol/sdk/types.js";
import {createServer} from "node:net";
const token="a".repeat(64),port=18082;
const req={url:"/mcp",method:"POST",headers:{host:"127.0.0.1:18082",authorization:"Bearer "+token,"content-type":"application/json"}};
test("bearer token is exact and malformed headers denied",()=>{assert.equal(validToken(token),true);assert.equal(authorized(req.headers.authorization,token),true);for(const h of [undefined,"Bearer "+"b".repeat(64),"Bearer "+token+"x","Basic "+token,["Bearer "+token]])assert.equal(authorized(h,token),false);});
test("HTTP gate rejects cross-origin, wrong host, path, auth and method",()=>{assert.equal(checkRequest(req,token,port),0);for(const [patch,status] of [[{host:"evil.example"},403],[{origin:"https://evil.example"},403],[{authorization:"Bearer "+"b".repeat(64)},401],[{"content-type":"text/plain"},415],[{"content-length":"65537"},413],[{"mcp-session-id":"unexpected"},400]])assert.equal(checkRequest({...req,headers:{...req.headers,...patch}},token,port),status);assert.equal(checkRequest({...req,url:"/other"},token,port),404);assert.equal(checkRequest({...req,method:"GET"},token,port),405);});
test("real HTTP SDK handshake, tool calls and auth isolation",async()=>{
 const probe=createServer();await new Promise(resolve=>probe.listen(0,"127.0.0.1",resolve));const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
 let called=0;
 const makeServer=()=>{const server=new Server({name:"test",version:"1.0.0"},{capabilities:{tools:{}}});server.setRequestHandler(ListToolsRequestSchema,async()=>({tools:[{name:"probe",description:"test",inputSchema:{type:"object"}}]}));server.setRequestHandler(CallToolRequestSchema,async()=>{called++;return {content:[{type:"text",text:"ok"}]};});return server;};
 const h=await startHttp({token,makeServer,port}),url=new URL("http://127.0.0.1:"+port+"/mcp");const client=new Client({name:"test-client",version:"1.0.0"});
 try{const denied=await fetch(url,{method:"POST",headers:{"content-type":"application/json"},body:"{}"});assert.equal(denied.status,401);assert.equal(called,0);await client.connect(new StreamableHTTPClientTransport(url,{requestInit:{headers:{Authorization:"Bearer "+token}}}));assert.equal((await client.listTools()).tools[0].name,"probe");assert.equal((await client.callTool({name:"probe",arguments:{}})).content[0].text,"ok");assert.equal(called,1);}finally{await client.close();await h.close();}
});

test("cloud binding is emitted only after local bearer authentication and raw stateless tool calls work",async()=>{
 const probe=createServer();await new Promise(resolve=>probe.listen(0,"127.0.0.1",resolve));const port=probe.address().port;await new Promise(resolve=>probe.close(resolve));
 const makeServer=()=>{const server=new Server({name:"cloud-test",version:"1.0.0"},{capabilities:{tools:{}}});server.setRequestHandler(CallToolRequestSchema,async()=>({content:[{type:"text",text:"bound"}]}));return server;};
 const h=await startHttp({token,makeServer,port,cloudBinding:"10"}),url="http://127.0.0.1:"+port+"/mcp";
 const body=JSON.stringify({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"bale_status",arguments:{}}});
 try{
  const headers={"content-type":"application/json",accept:"application/json, text/event-stream"};
  const denied=await fetch(url,{method:"POST",headers,body});
  assert.equal(denied.status,401);assert.equal(denied.headers.get("x-balemcp-cloud-binding"),null);
  const allowed=await fetch(url,{method:"POST",headers:{...headers,authorization:"Bearer "+token},body});
  assert.equal(allowed.status,200);assert.equal(allowed.headers.get("x-balemcp-cloud-binding"),"10");
  assert.equal((await allowed.json()).result.content[0].text,"bound");
 }finally{await h.close();}
});
