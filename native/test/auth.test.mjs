import test from "node:test";
import assert from "node:assert/strict";
import {authFailure} from "../auth-diagnostics.mjs";
import {createRequire} from "node:module";
import {existsSync} from "node:fs";
import {fileURLToPath} from "node:url";
const require=createRequire(import.meta.url);
test("diagnostics identify stage and RPC status without raw message",()=>{
 assert.equal(authFailure("START_PHONE_AUTH",{name:"BaleRpcError",code:7,message:"PERMISSION_DENIED"}),"BALE_LOGIN_FAILED_START_PHONE_AUTH_PERMISSION_DENIED_STATUS_7");
 assert.equal(authFailure("VALIDATE_CODE",{name:"BaleRpcError",code:3,message:"secret raw server message"}),"BALE_LOGIN_FAILED_VALIDATE_CODE_RPC_REJECTED_STATUS_3");
});
test("diagnostics preserve allowlisted network codes only",()=>{
 assert.equal(authFailure("START_PHONE_AUTH",{name:"TypeError",message:"fetch failed",cause:{code:"UND_ERR_CONNECT_TIMEOUT"}}),"BALE_LOGIN_FAILED_START_PHONE_AUTH_UND_ERR_CONNECT_TIMEOUT");
 assert.equal(authFailure("private value",{name:"Error",message:"secret",code:"secret"}),"BALE_LOGIN_FAILED_UNKNOWN_STAGE_UNCLASSIFIED");
});
const path=fileURLToPath(new URL("../.sdk/balejs/dist/core/grpc.js",import.meta.url));
const frame=(flag,body)=>{const h=Buffer.alloc(5);h[0]=flag;h.writeUInt32BE(body.length,1);return Buffer.concat([h,body]);};
test("gRPC-web unary data excludes trailer frame",{skip:!existsSync(path)},()=>{
 const {cleanGrpcBody}=require(path);
 const data=Buffer.from([10,1,65]);
 const trailers=frame(0x80,Buffer.from("grpc-status: 0\r\n"));
 assert.deepEqual(cleanGrpcBody(Buffer.concat([frame(0,data),trailers])),data);
 assert.throws(()=>cleanGrpcBody(frame(0x80,Buffer.from("grpc-status: 7\r\ngrpc-message: PERMISSION_DENIED\r\n"))),e=>e.code===7);
 assert.throws(()=>cleanGrpcBody(Buffer.from([0,0,0,0,4,1])),/GRPC_FRAME_INVALID/);
});
