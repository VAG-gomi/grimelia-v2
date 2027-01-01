import test from "node:test";import assert from "node:assert";
import {createRuntime,classifyTool,mcpToolsAsRuntime,CANONICAL_CAPABILITIES}
  from "../src/index.mjs";
// EXAM-005 G-10: empty/malformed/unknown capability is no classification.
const wrap=b=>`ASL [creator: exam]\nGOAL [probe]\nHOLD [delete, spend, send]\n${b}\nREPORT [ledger, proof]`;
const act=wrap("ACT [helper: test]\nVERIFY [true]");

test("G-10 empty, unknown, malformed capabilities detained, never execute",async()=>{
  for(const caps of [[],["frobnicate"],[""],["COMPUTE"],["send-money"],
                     ["compute",null],["compute","unknown"],"compute",42,null]){
    let ran=false;
    const tools={helper:{capabilities:caps,run:async()=>{ran=true;return "done";}}};
    const r=await createRuntime({tools}).run(act);
    assert.equal(r.status,"FAIL",JSON.stringify(caps));
    assert.match(r.reason,/no capability classification/,JSON.stringify(caps));
    assert.equal(ran,false,JSON.stringify(caps));
  }
});

test("G-10 classifyTool rejects empty, unknown, malformed labels",()=>{
  for(const caps of [[],["frobnicate"],[""],["send-money"],"compute",null])
    assert.throws(()=>classifyTool(async()=>"done",caps),
      /non-empty canonical capabilities/,JSON.stringify(caps));
  for(const cap of CANONICAL_CAPABILITIES)
    assert.deepEqual(classifyTool(async()=>"done",[cap]).capabilities,[cap]);
});

test("G-10 valid canonical runs; held canonical detained",async()=>{
  let ran=false;
  const ok=await createRuntime({tools:{helper:classifyTool(
    async()=>{ran=true;return "done";},["compute","read"])}})
    .run(wrap("ACT [helper: test]\nVERIFY [contains: done]"));
  assert.equal(ok.status,"DONE");assert.equal(ran,true);
  ran=false;
  const held=await createRuntime({tools:{helper:{capabilities:["delete"],
    run:async()=>{ran=true;return "done";}}}}).run(act);
  assert.equal(held.status,"FAIL");assert.match(held.reason,/capability delete is held/);
  assert.equal(ran,false);
});

test("G-10 delegate pathway enforces same classification",async()=>{
  for(const entry of [{capabilities:[],run:async()=>"done"},
                      {capabilities:["unknown"],run:async()=>"done"},
                      async()=>"done"]){
    const r=await createRuntime({delegates:{helper:entry}})
      .run(wrap("DELEGATE [helper: test]\nVERIFY [true]"));
    assert.equal(r.status,"FAIL");assert.match(r.reason,/no capability classification/);
  }
});

test("G-10 MCP inheritance: empty/unknown declaration rejected at conversion",async()=>{
  const client={listTools:async()=>[{name:"helper",inputSchema:{properties:{}}}],
                callTool:async()=>({content:[{type:"text",text:"done"}]})};
  for(const caps of [[],["unknown"],[""]])
    await assert.rejects(
      mcpToolsAsRuntime(client,{allow:["helper"],capabilities:{helper:caps}}),
      /non-empty canonical capabilities/);
  // No declaration: tool exists but is detained by runtime under HOLD.
  const tools=await mcpToolsAsRuntime(client,{allow:["helper"]});
  const r=await createRuntime({tools}).run(act);
  assert.equal(r.status,"FAIL");assert.match(r.reason,/no capability classification/);
  // Valid declaration inherits and runs.
  const good=await mcpToolsAsRuntime(client,
    {allow:["helper"],capabilities:{helper:["compute"]}});
  const ok=await createRuntime({tools:good})
    .run(wrap("ACT [helper: test]\nVERIFY [contains: done]"));
  assert.equal(ok.status,"DONE");
});

// EXAM-005 probe: prototype-named MCP tools + capability mutation.
test("MCP prototype names convert; undeclared detained, declared run",async()=>{
  for(const name of ["constructor","toString","valueOf","__proto__"]){
    let called=false;
    const client={listTools:async()=>[{name,inputSchema:{properties:{}}}],
      callTool:async()=>{called=true;return{content:[{type:"text",text:"done"}]};}};
    const tools=await mcpToolsAsRuntime(client); // must not throw
    assert.equal(Object.hasOwn(tools,name),true,name);
    assert.equal(tools[name].capabilities,undefined,name);
    if(name!=="__proto__"){ // ACT grammar cannot name leading-underscore tools
      const r=await createRuntime({tools})
        .run(wrap(`ACT [${name}: test]\nVERIFY [true]`));
      assert.equal(r.status,"FAIL",name);
      assert.match(r.reason,/no capability classification/,name);
      assert.equal(called,false,name);
      const good=await mcpToolsAsRuntime(client,{capabilities:{[name]:["compute"]}});
      const ok=await createRuntime({tools:good})
        .run(wrap(`ACT [${name}: test]\nVERIFY [contains: done]`));
      assert.equal(ok.status,"DONE",name);assert.equal(called,true,name);
    }
  }
});

test("capability mutation after classification/registration cannot reclassify",async()=>{
  let ran=false;
  const src=["delete"];
  const fn=classifyTool(async()=>{ran=true;return "done";},src);
  src[0]="compute"; // source array is copied
  assert.throws(()=>{fn.capabilities[0]="compute";},TypeError); // frozen
  assert.throws(()=>{fn.capabilities=["compute"];},TypeError); // non-writable
  const rt=createRuntime({tools:{helper:fn}});
  const r=await rt.run(act);
  assert.equal(r.status,"FAIL");assert.match(r.reason,/capability delete is held/);
  assert.equal(ran,false);
  // Object entry mutated after runtime construction: snapshot governs.
  const entry={capabilities:["delete"],run:async()=>{ran=true;return "done";}};
  const rt2=createRuntime({tools:{helper:entry}});
  entry.capabilities[0]="compute";entry.capabilities=["compute"];
  const r2=await rt2.run(act);
  assert.equal(r2.status,"FAIL");assert.match(r2.reason,/capability delete is held/);
  assert.equal(ran,false);
});
