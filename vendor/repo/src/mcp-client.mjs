import {spawn} from "node:child_process";
import {classifyTool} from "./runtime.mjs";
import {PACKAGE_NAME,PACKAGE_VERSION} from "./version.mjs";
// Minimal MCP stdio client: JSON-RPC 2.0, newline-delimited.
// Bridge law: only allowlisted MCP tools become runtime tools.
//
// The server is untrusted input: malformed lines (null, arrays,
// primitives, oversized) never crash the host; server-initiated
// requests/notifications can never resolve a pending client request
// even when their id collides with one (id-steal); response ids must
// match exactly, type included; stderr is drained (bounded tail kept
// for diagnostics) so a flooding server cannot deadlock on a full
// pipe; a failed/timed-out initialize kills the child so no orphan
// server is left running.
const MAX_LINE_BYTES=8*1024*1024;
const isPlainObject=o=>!!o&&typeof o==="object"&&!Array.isArray(o);

export async function connectMcpServer(command,args=[],
  {timeoutMs=10000}={}){
  if(typeof command!=="string"||!command)
    throw new Error("connectMcpServer needs a command");
  if(!Array.isArray(args)||args.some(a=>typeof a!=="string"))
    throw new Error("connectMcpServer args must be strings");
  if(!Number.isFinite(timeoutMs)||timeoutMs<=0)
    throw new Error("connectMcpServer timeoutMs must be positive");
  const proc=spawn(command,args,{stdio:["pipe","pipe","pipe"]});
  const pending=new Map();let nextId=1,dead=null,stderrTail="";
  const failAll=e=>{
    if(!dead)dead=e;
    for(const p of pending.values())p.reject(dead);
    pending.clear();
  };
  proc.on("error",failAll);
  proc.on("exit",code=>failAll(
    new Error(`MCP server exited ${code}`+
      (stderrTail?`: ${stderrTail.trim().slice(-200)}`:""))));
  // Drain stderr continuously; keep only a bounded tail.
  proc.stderr.on("data",chunk=>{
    stderrTail=(stderrTail+chunk.toString("utf8")).slice(-4096);
  });
  proc.stderr.on("error",()=>{});
  proc.stdin.on("error",()=>{}); // EPIPE surfaces via exit/error
  const send=o=>{
    try{proc.stdin.write(JSON.stringify(o)+"\n");return true;}
    catch{return false;}
  };
  const handleLine=line=>{
    if(!line.trim())return;
    if(Buffer.byteLength(line)>MAX_LINE_BYTES){
      failAll(new Error("MCP server sent oversized message"));
      try{proc.kill();}catch{}
      return;
    }
    let msg;
    try{msg=JSON.parse(line);}catch{return;}
    if(!isPlainObject(msg))return; // null/array/primitive: ignore
    if(typeof msg.method==="string"){
      // Server-initiated request or notification. It is never a
      // response to our request, whatever id it carries.
      if(msg.id!==undefined&&
         (typeof msg.id==="string"||typeof msg.id==="number"))
        send({jsonrpc:"2.0",id:msg.id,
          error:{code:-32601,message:"method not supported by client"}});
      return;
    }
    if(!Object.hasOwn(msg,"id"))return;
    const p=pending.get(msg.id); // exact id match, type included
    if(!p)return;
    const hasResult=Object.hasOwn(msg,"result");
    const hasError=Object.hasOwn(msg,"error")&&msg.error!==null;
    if(hasResult===hasError)return; // malformed response: keep waiting
    pending.delete(msg.id);
    if(hasError){
      const message=isPlainObject(msg.error)&&
        typeof msg.error.message==="string"
        ?msg.error.message:"MCP error";
      p.reject(new Error(message));
    }else p.resolve(msg.result);
  };
  // Bounded line splitter over stdout (readline would buffer an
  // unterminated line without limit).
  let buffer=Buffer.alloc(0);
  proc.stdout.on("data",chunk=>{
    buffer=Buffer.concat([buffer,chunk]);
    let idx;
    while((idx=buffer.indexOf(0x0a))>=0){
      const line=buffer.subarray(0,idx).toString("utf8");
      buffer=buffer.subarray(idx+1);
      handleLine(line);
    }
    if(buffer.length>MAX_LINE_BYTES){
      buffer=Buffer.alloc(0);
      failAll(new Error("MCP server sent oversized message"));
      try{proc.kill();}catch{}
    }
  });
  proc.stdout.on("error",()=>{});
  const request=(method,params={})=>new Promise((resolve,reject)=>{
    if(dead)return reject(dead);
    const id=nextId++;
    const timer=setTimeout(()=>{
      pending.delete(id);
      reject(new Error(`MCP timeout ${method}`));
    },timeoutMs);
    pending.set(id,{
      resolve:v=>{clearTimeout(timer);resolve(v);},
      reject:e=>{clearTimeout(timer);reject(e);}});
    if(!send({jsonrpc:"2.0",id,method,params})){
      pending.delete(id);clearTimeout(timer);
      reject(dead||new Error("MCP server stdin closed"));
    }
  });
  const kill=()=>{
    try{proc.stdin.end();}catch{}
    try{proc.kill();}catch{}
    const t=setTimeout(()=>{try{proc.kill("SIGKILL");}catch{}},1000);
    t.unref?.();
  };
  let init;
  try{
    init=await request("initialize",{protocolVersion:"2024-11-05",
      capabilities:{},clientInfo:{name:PACKAGE_NAME,
        version:PACKAGE_VERSION}});
    if(!isPlainObject(init))
      throw new Error("MCP initialize returned malformed result");
  }catch(e){
    kill(); // never leave an orphan server behind a failed connect
    throw e;
  }
  send({jsonrpc:"2.0",method:"notifications/initialized"});
  return {init,proc,
    listTools:async()=>{
      const result=await request("tools/list");
      if(!isPlainObject(result)||!Array.isArray(result.tools))
        throw new Error("MCP tools/list returned malformed result");
      return validateToolList(result.tools);
    },
    callTool:(name,args={})=>{
      if(typeof name!=="string"||!name)
        return Promise.reject(new Error("MCP callTool needs a tool name"));
      if(!isPlainObject(args))
        return Promise.reject(
          new Error("MCP callTool arguments must be an object"));
      return request("tools/call",{name,arguments:args});
    },
    close:kill};
}
const SCHEMA_TYPES=new Set(
  ["string","number","integer","boolean","object","array","null"]);
function validateToolList(tools){
  if(!Array.isArray(tools))
    throw new Error("MCP tool list must be an array");
  const seen=new Set();
  for(const t of tools){
    if(!isPlainObject(t)||typeof t.name!=="string"||!t.name)
      throw new Error("MCP tool entry must have a name");
    if(seen.has(t.name))
      throw new Error(`MCP duplicate tool ${t.name}`);
    seen.add(t.name);
    const schema=t.inputSchema;
    if(schema!==undefined){
      if(!isPlainObject(schema))
        throw new Error(`MCP tool ${t.name} has malformed inputSchema`);
      if(schema.type!==undefined&&schema.type!=="object")
        throw new Error(`MCP tool ${t.name} inputSchema must be object`);
      if(schema.properties!==undefined&&
         !isPlainObject(schema.properties))
        throw new Error(`MCP tool ${t.name} properties must be an object`);
      for(const[key,prop]of Object.entries(schema.properties||{})){
        if(!isPlainObject(prop))
          throw new Error(
            `MCP tool ${t.name} property ${key} has malformed schema`);
        if(prop.type!==undefined&&!SCHEMA_TYPES.has(prop.type))
          throw new Error(
            `MCP tool ${t.name} property ${key} has bad type ${prop.type}`);
      }
      if(schema.required!==undefined&&
         (!Array.isArray(schema.required)||
          schema.required.some(k=>typeof k!=="string")))
        throw new Error(`MCP tool ${t.name} required must be strings`);
    }
  }
  return tools;
}
function coerceArg(toolName,key,schema,value){
  const bad=()=>new Error(
    `MCP tool ${toolName} argument ${key} must be ${schema.type}`);
  switch(schema.type){
    case undefined:return value;
    case "string":
      if(typeof value==="string")return value;
      if(typeof value==="number"&&Number.isFinite(value)||
         typeof value==="boolean")return String(value);
      throw bad();
    case "number":
    case "integer":{
      let n;
      if(typeof value==="number")n=value;
      else if(typeof value==="string"&&value.trim()!=="")n=Number(value);
      else throw bad();
      if(!Number.isFinite(n))throw bad();
      if(schema.type==="integer"&&!Number.isInteger(n))throw bad();
      return n;
    }
    case "boolean":
      if(typeof value==="boolean")return value;
      if(value==="true")return true;
      if(value==="false")return false;
      throw bad();
    case "object":
      if(isPlainObject(value))return value;
      throw bad();
    case "array":
      if(Array.isArray(value))return value;
      throw bad();
    case "null":
      if(value===null)return null;
      throw bad();
    default:throw bad();
  }
}
// Convert allowlisted MCP tools into runtime tools. Positional ACT args
// map onto inputSchema properties in order, coerced strictly against
// the declared type: booleans stay booleans, missing optional args are
// omitted (never NaN/false), missing required args and type mismatches
// throw before the server is called. MCP tools are unclassified by
// default and detained under HOLD; the host must declare canonical
// capabilities per tool, e.g.
// mcpToolsAsRuntime(client,{allow:["add_numbers"],capabilities:{add_numbers:["compute"]}})
export async function mcpToolsAsRuntime(client,
  {allow=null,capabilities={}}={}){
  if(!client||typeof client.listTools!=="function"||
     typeof client.callTool!=="function")
    throw new Error("mcpToolsAsRuntime needs an MCP client");
  if(allow!==null&&(!Array.isArray(allow)||
     allow.some(a=>typeof a!=="string")))
    throw new Error("mcpToolsAsRuntime allow must be an array of names");
  if(!isPlainObject(capabilities))
    throw new Error("mcpToolsAsRuntime capabilities must be an object");
  const tools=validateToolList(await client.listTools());
  const out={};
  for(const t of tools){
    if(allow&&!allow.includes(t.name))continue;
    const props=Object.entries(t.inputSchema?.properties||{});
    const required=new Set(t.inputSchema?.required||[]);
    const fn=async(args)=>{
      if(!Array.isArray(args))
        throw new Error(`MCP tool ${t.name} arguments must be an array`);
      // Extra positional ACT args beyond the schema are ignored, as
      // before: ACT always passes its argument list.
      const obj={};
      props.forEach(([key,schema],i)=>{
        const value=args[i];
        if(value===undefined){
          if(required.has(key))
            throw new Error(
              `MCP tool ${t.name} missing required argument ${key}`);
          return; // omit optional, never invent NaN/false/null
        }
        // defineProperty so __proto__/constructor keys become real own
        // properties that survive JSON.stringify to the server.
        Object.defineProperty(obj,key,{
          value:coerceArg(t.name,key,schema,value),
          enumerable:true,writable:true,configurable:true});
      });
      const r=await client.callTool(t.name,obj);
      if(!isPlainObject(r))
        throw new Error(`MCP tool ${t.name} returned malformed result`);
      if(r.content!==undefined&&!Array.isArray(r.content))
        throw new Error(`MCP tool ${t.name} returned malformed content`);
      const text=(r.content||[])
        .filter(c=>isPlainObject(c)&&c.type==="text"&&
          typeof c.text==="string")
        .map(c=>c.text).join("\n");
      if(r.isError)throw new Error(text||`MCP tool ${t.name} error`);
      const num=Number(text);
      return text.trim()!==""&&Number.isFinite(num)?num:text;
    };
    if(Object.hasOwn(capabilities,t.name))
      classifyTool(fn,capabilities[t.name]);
    Object.defineProperty(out,t.name,{value:fn,enumerable:true,
      writable:true,configurable:true});
  }
  return out;
}
