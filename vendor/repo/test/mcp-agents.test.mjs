import test from "node:test";
import assert from "node:assert/strict";
import {connectMcpServer,mcpToolsAsRuntime,createRuntime,createTwoAgents,demoTools} from "../src/index.mjs";
const serverPath=new URL("../src/mcp-server.mjs",import.meta.url).pathname;
const wrap=body=>`ASL [creator: test]\nGOAL [test]\nHOLD [delete, spend, send]\n${body}\nREPORT [ledger, proof]`;
test("MCP bridge: real subprocess, list and call tools",async()=>{
  const client=await connectMcpServer(process.execPath,[serverPath]);
  try{
    const tools=await client.listTools();
    assert.deepEqual(tools.map(t=>t.name),
      ["validate_program","narrate_program","add_numbers","echo"]);
    const r=await client.callTool("add_numbers",{a:20,b:22});
    assert.equal(r.content[0].text,"42");
    const bad=await client.callTool("narrate_program",{text:"WISH [x]"});
    assert.equal(bad.isError,true);
  }finally{client.close();}
});
test("MCP tools run inside language ACT, allowlist enforced",async()=>{
  const client=await connectMcpServer(process.execPath,[serverPath]);
  try{
    const tools=await mcpToolsAsRuntime(client,{allow:["add_numbers"],capabilities:{add_numbers:["compute"]}});
    assert.deepEqual(Object.keys(tools),["add_numbers"]);
    const r=await createRuntime({tools}).run(wrap("ACT [add_numbers: 20, 22]\nVERIFY [last == 42]"));
    assert.equal(r.status,"DONE"); assert.equal(r.results[0].result,42);
    const denied=await createRuntime({tools}).run(wrap("ACT [echo: hi]\nVERIFY [last == hi]"));
    assert.equal(denied.status,"FAIL"); // echo not allowlisted
  }finally{client.close();}
});
test("two agents: A delegates, B proof verified, result accepted",async()=>{
  const programB=wrap("ACT [add: 20, 22]\nVERIFY [last == 42]")
    .replace("creator: test","agent: helper");
  const {a}=createTwoAgents({toolsB:demoTools,programB});
  const r=await a.run(wrap("DELEGATE [helper: add]\nVERIFY [last == 42]"));
  assert.equal(r.status,"DONE"); assert.equal(r.results[0].result,42);
});
test("two agents: B failing its own VERIFY is rejected by A",async()=>{
  const programB=wrap("ACT [add: 1, 1]\nVERIFY [last == 99]")
    .replace("creator: test","agent: helper");
  const {a}=createTwoAgents({toolsB:demoTools,programB});
  const r=await a.run(wrap("DELEGATE [helper: add]\nVERIFY [last == 2]"));
  assert.equal(r.status,"FAIL"); assert.match(r.reason,/agent-b status FAIL/);
});
test("two agents: B cannot break its own HOLD for A",async()=>{
  const programB=wrap("ACT [delete: files]\nVERIFY [last == x]")
    .replace("creator: test","agent: helper");
  const {a}=createTwoAgents({toolsB:{delete:()=>"gone"},programB});
  const r=await a.run(wrap("DELEGATE [helper: delete]\nVERIFY [last == gone]"));
  assert.notEqual(r.status,"DONE");
});
