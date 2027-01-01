import test from "node:test";
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {connectMcpServer} from "../src/index.mjs";
const serverPath=new URL("../src/mcp-server.mjs",import.meta.url).pathname;

// L-01: malformed JSON line was silently ignored (no -32700).
test("L-01 malformed JSON returns parse error -32700, server stays alive",async()=>{
  const proc=spawn(process.execPath,[serverPath],{stdio:["pipe","pipe","pipe"]});
  let out=""; proc.stdout.on("data",d=>out+=d);
  proc.stdin.write("not json{\n");
  proc.stdin.write(JSON.stringify({jsonrpc:"2.0",id:7,method:"ping"})+"\n");
  for(let i=0;i<100&&out.trim().split("\n").filter(Boolean).length<2;i++)
    await new Promise(r=>setTimeout(r,50));
  proc.kill();
  const msgs=out.trim().split("\n").filter(Boolean).map(l=>JSON.parse(l));
  const parse=msgs.find(m=>m.error?.code===-32700);
  assert.ok(parse,"expected -32700 parse error");
  assert.equal(parse.id,null);
  assert.ok(msgs.find(m=>m.id===7&&m.result),"ping still answered");
});

// L-02: missing/wrong-typed/non-finite args silently succeeded (NaN/Infinity/coerced).
test("L-02 malformed args return isError, valid args unchanged",async()=>{
  const client=await connectMcpServer(process.execPath,[serverPath]);
  try{
    for(const [name,args] of [
      ["add_numbers",{}],["add_numbers",{a:"x",b:2}],["add_numbers",{a:1}],
      ["add_numbers",{a:1e308,b:1e308}],["add_numbers",{a:null,b:2}],
      ["echo",{}],["echo",{text:74}],["validate_program",{}],
      ["narrate_program",{text:5}],
    ]){
      const r=await client.callTool(name,args);
      assert.equal(r.isError,true,`${name} ${JSON.stringify(args)} must be isError`);
    }
    assert.equal((await client.callTool("add_numbers",{a:20,b:22})).content[0].text,"42");
    assert.equal((await client.callTool("echo",{text:"hi"})).content[0].text,"hi");
  }finally{client.close();}
});
