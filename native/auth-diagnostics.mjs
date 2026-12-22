// Only fixed labels and numeric status codes are emitted. Never expose raw
// response bodies, headers, URLs, exception messages or request payloads.
const known=new Set(["PHONE_NUMBER_INVALID","PHONE_NUMBER_UNOCCUPIED","PHONE_NUMBER_BANNED","PHONE_CODE_INVALID","PHONE_CODE_EXPIRED","PHONE_CODE_EMPTY","PASSWORD_NEEDED","SESSION_PASSWORD_NEEDED","PASSWORD_REQUIRED","PASSWORD_INVALID","PASSWORD_HASH_INVALID","FLOOD_WAIT","TOO_MANY_REQUESTS","RESOURCE_EXHAUSTED","UNAUTHENTICATED","PERMISSION_DENIED","INVALID_ARGUMENT","UNAVAILABLE","DEADLINE_EXCEEDED","INTERNAL","UNIMPLEMENTED","GRPC_FRAME_INVALID","GRPC_COMPRESSED_FRAME_UNSUPPORTED"]);
const network=new Set(["ENOTFOUND","EAI_AGAIN","ECONNREFUSED","ECONNRESET","ETIMEDOUT","ENETUNREACH","EHOSTUNREACH","UND_ERR_CONNECT_TIMEOUT","UND_ERR_HEADERS_TIMEOUT","UND_ERR_BODY_TIMEOUT","UND_ERR_SOCKET","CERT_HAS_EXPIRED","UNABLE_TO_VERIFY_LEAF_SIGNATURE","SELF_SIGNED_CERT_IN_CHAIN","DEPTH_ZERO_SELF_SIGNED_CERT"]);
const stages=new Set(["START_PHONE_AUTH","VALIDATE_CODE","VALIDATE_PASSWORD","SESSION_RESPONSE"]);
export function authFailure(stage,error){
 const phase=stages.has(stage)?stage:"UNKNOWN_STAGE";
 const e=error??{};
 let m=typeof e.message==="string"?e.message.slice(0,256):"";
 try{m=decodeURIComponent(m);}catch{}
 m=m.trim().toUpperCase();
 let reason="UNCLASSIFIED";
 if(known.has(m))reason=m;
 else if(/^FLOOD_WAIT_\d+$/.test(m))reason="FLOOD_WAIT";
 else if(/^HTTP [1-5]\d\d$/.test(m))reason=m.replace(" ","_");
 else if(e.name==="AbortError"||e.name==="TimeoutError")reason="NETWORK_TIMEOUT";
 else if(network.has(e.cause?.code))reason=e.cause.code;
 else if(network.has(e.code))reason=e.code;
 else if(e.name==="BaleRpcError")reason="RPC_REJECTED";
 else if(e.name==="RangeError"||/^(?:INDEX OUT OF RANGE|INVALID WIRE TYPE|INVALID TAG)/.test(m))reason="PROTOBUF_DECODE_FAILED";
 else if(e.name==="TypeError"&&m==="FETCH FAILED")reason="NETWORK_FETCH_FAILED";
 const status=Number.isInteger(e.code)&&e.code>=0&&e.code<=599?"_STATUS_"+e.code:"";
 return "BALE_LOGIN_FAILED_"+phase+"_"+reason+status;
}
