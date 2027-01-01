#!/usr/bin/env node
// MCP stdio server exposing the agent language to other agents.
// Tools: validate_program, narrate_program, add_numbers, echo.
import {validate,narrate} from "./index.mjs";
import {PACKAGE_NAME,PACKAGE_VERSION} from "./version.mjs";
const TOOLS=[
 {name:"validate_program",description:"Validate a Jerusalem language program; returns PASS or REPAIR reason",
  inputSchema:{type:"object",properties:{text:{type:"string"}},required:["text"]}},
 {name:"narrate_program",description:"Narrate a Jerusalem language program in plain English",
  inputSchema:{type:"object",properties:{text:{type:"string"}},required:["text"]}},
 {name:"add_numbers",description:"Add two numbers",
  inputSchema:{type:"object",properties:{a:{type:"number"},b:{type:"number"}},required:["a","b"]}},
 {name:"echo",description:"Echo text back",
  inputSchema:{type:"object",properties:{text:{type:"string"}},required:["text"]}},
];
function validateArgs(name,args){
  const tool=TOOLS.find(t=>t.name===name);
  if(!tool)throw new Error(`unknown tool ${name}`);
  if(!args||typeof args!=="object"||Array.isArray(args))
    throw new Error(`invalid arguments for ${name}: expected object`);
  // Strict schema: unknown keys are rejected, every declared property
  // present is type-checked, required keys must be present.
  for(const key of Object.keys(args))
    if(!Object.hasOwn(tool.inputSchema.properties,key))
      throw new Error(`invalid arguments for ${name}: unknown argument ${key}`);
  for(const[key,prop]of Object.entries(tool.inputSchema.properties)){
    const required=(tool.inputSchema.required||[]).includes(key);
    if(!Object.hasOwn(args,key)){
      if(required)
        throw new Error(`invalid arguments for ${name}: ${key} is required`);
      continue;
    }
    const value=args[key];
    if(prop.type==="string"&&typeof value!=="string")
      throw new Error(`invalid arguments for ${name}: ${key} must be a string`);
    if(prop.type==="number"&&(typeof value!=="number"||!Number.isFinite(value)))
      throw new Error(`invalid arguments for ${name}: ${key} must be a finite number`);
    if(prop.type==="boolean"&&typeof value!=="boolean")
      throw new Error(`invalid arguments for ${name}: ${key} must be a boolean`);
    if(prop.type==="integer"&&!Number.isInteger(value))
      throw new Error(`invalid arguments for ${name}: ${key} must be an integer`);
  }
}
function call(name,args={}){
  validateArgs(name,args);
  switch(name){
    case "validate_program":{const v=validate(args.text);
      return v.verdict==="PASS"?"PASS":"REPAIR: "+v.reason;}
    case "narrate_program":{const v=validate(args.text);
      if(v.verdict!=="PASS")throw new Error("REPAIR: "+v.reason); return narrate(v.ast);}
    case "add_numbers":{const sum=args.a+args.b;
      if(!Number.isFinite(sum))throw new Error("invalid arguments for add_numbers: result must be finite");
      return String(sum);}
    case "echo":return args.text;
    default:throw new Error(`unknown tool ${name}`);
  }
}
const send=o=>process.stdout.write(JSON.stringify(o)+"\n");
const invalidRequest=()=>send({jsonrpc:"2.0",id:null,
  error:{code:-32600,message:"Invalid Request"}});
const MAX_LINE_BYTES=8*1024*1024;
function handleLine(line){
  if(!line.trim())return;
  if(Buffer.byteLength(line)>8*1024*1024){
    send({jsonrpc:"2.0",id:null,
      error:{code:-32700,message:"Parse error: message too large"}});
    return;
  }
  let msg; try{msg=JSON.parse(line);}
  catch{send({jsonrpc:"2.0",id:null,error:{code:-32700,message:"Parse error"}});return;}
  // JSON-RPC 2.0 shape: plain object (no batches), jsonrpc:"2.0",
  // string method, id a string or finite number when present.
  // Notifications (no id) are never answered and never execute tools.
  if(!msg||typeof msg!=="object"||Array.isArray(msg)||
     msg.jsonrpc!=="2.0"||typeof msg.method!=="string"||!msg.method){
    invalidRequest();return;}
  if(msg.id===undefined)return; // notification
  if(typeof msg.id!=="string"&&
     !(typeof msg.id==="number"&&Number.isFinite(msg.id))){
    invalidRequest();return;}
  if(msg.params!==undefined&&
     (!msg.params||typeof msg.params!=="object"||Array.isArray(msg.params))){
    send({jsonrpc:"2.0",id:msg.id,
      error:{code:-32602,message:"Invalid params"}});return;}
  try{
    let result;
    if(msg.method==="initialize")result={protocolVersion:"2024-11-05",
      capabilities:{tools:{}},serverInfo:{name:PACKAGE_NAME,version:PACKAGE_VERSION}};
    else if(msg.method==="tools/list")result={tools:TOOLS};
    else if(msg.method==="tools/call"){
      try{
        if(typeof msg.params?.name!=="string")
          throw new Error("invalid arguments: tool name must be a string");
        result={content:[{type:"text",
          text:call(msg.params.name,msg.params.arguments)}]};
      }catch(e){result={content:[{type:"text",text:e.message}],isError:true};}
    }
    else if(msg.method==="ping")result={};
    else{
      send({jsonrpc:"2.0",id:msg.id,
        error:{code:-32601,message:`unknown method ${msg.method}`}});
      return;
    }
    send({jsonrpc:"2.0",id:msg.id,result});
  }catch(e){send({jsonrpc:"2.0",id:msg.id,error:{code:-32601,message:e.message}});}
}
// Bounded line splitter over stdin (readline would buffer an
// unterminated line without limit, so the 8MiB cap gave no memory
// bound): past the cap the parse error is sent immediately and the
// rest of the oversized line is discarded chunk by chunk until its
// newline, then normal framing resumes.
let buffer=Buffer.alloc(0),discarding=false;
process.stdin.on("data",chunk=>{
  let data=chunk;
  while(data.length){
    if(discarding){
      const idx=data.indexOf(0x0a);
      if(idx<0)return;
      discarding=false;data=data.subarray(idx+1);continue;
    }
    const idx=data.indexOf(0x0a);
    if(idx<0){
      buffer=Buffer.concat([buffer,data]);
      if(buffer.length>MAX_LINE_BYTES){
        buffer=Buffer.alloc(0);discarding=true;
        send({jsonrpc:"2.0",id:null,
          error:{code:-32700,message:"Parse error: message too large"}});
      }
      return;
    }
    const line=Buffer.concat([buffer,data.subarray(0,idx)])
      .toString("utf8");
    buffer=Buffer.alloc(0);data=data.subarray(idx+1);
    handleLine(line);
  }
});
process.stdin.on("end",()=>{
  // A final unterminated line still counts (readline parity).
  if(!discarding&&buffer.length)handleLine(buffer.toString("utf8"));
  buffer=Buffer.alloc(0);
});
