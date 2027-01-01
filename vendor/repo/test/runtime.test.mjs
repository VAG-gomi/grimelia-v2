import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRuntime,verifyTrace,demoTools,classifyTool} from "../src/index.mjs";
const prog=readFileSync(new URL("../examples/runtime.agent",import.meta.url),"utf8");
const wrap=body=>`ASL [creator: test]\nGOAL [test]\nHOLD [delete, spend, send]\n${body}\nREPORT [ledger, proof]`;
test("runtime executes registered tools, proof verifies",async()=>{
  const r=await createRuntime({tools:demoTools}).run(prog);
  assert.equal(r.status,"DONE");
  assert.deepEqual(r.results.map(x=>x.result),[42,"fate locked"]);
  assert.equal(r.memory.result,"42");
  assert.equal(r.traceValid,true);
  assert.match(r.proof,/^[0-9a-f]{64}$/);
});
test("tampered trace is detected",async()=>{
  const r=await createRuntime({tools:demoTools}).run(prog);
  const bad=structuredClone(r.trace); bad[3].result="999";
  assert.equal(verifyTrace(bad),false);
});
test("invalid program executes nothing",async()=>{
  let ran=false;
  const r=await createRuntime({tools:{echo:()=>{ran=true;}}})
    .run(wrap("ACT [delete: files]\nVERIFY [last == x]"));
  assert.equal(r.status,"REPAIR"); assert.equal(ran,false);
});
test("unregistered tool fails closed, no crash",async()=>{
  const r=await createRuntime({tools:demoTools}).run(wrap("ACT [fly: moon]\nVERIFY [last == x]"));
  assert.equal(r.status,"FAIL"); assert.match(r.reason,/unregistered/);
});
test("held tool name refused at runtime too",async()=>{
  const r=await createRuntime({tools:{send:()=>"sent"}})
    .run(wrap("ACT [send: hello]\nVERIFY [last == sent]"));
  assert.notEqual(r.status,"DONE");
});
test("VERIFY failure stops later ACT",async()=>{
  let second=false;
  const tools={add:demoTools.add,echo:()=>{second=true;return "x";}};
  const r=await createRuntime({tools}).run(wrap(
    "ACT [add: 1, 1]\nVERIFY [last == 99]\nACT [echo: later]\nVERIFY [last == x]"));
  assert.equal(r.status,"FAIL"); assert.equal(second,false);
});
test("ASK waits and does not act after",async()=>{
  let ran=false;
  const r=await createRuntime({tools:{echo:()=>{ran=true;}}}).run(
    "ASL [external: page asks]\nGOAL [judge]\nHOLD [delete]\nASK [creator permission]\nREPORT [ledger, proof]");
  assert.equal(r.status,"WAITING"); assert.equal(ran,false);
});
test("LINK memory updates together",async()=>{
  const r=await createRuntime({tools:demoTools}).run(wrap(
    "REMEMBER [a: one]\nLINK [b = a]\nREMEMBER [a: two]\nACT [echo: done]\nVERIFY [last == done]"));
  assert.equal(r.memory.a,"two"); assert.equal(r.memory.b,"two");
});
test("DELEGATE calls registered delegate only",async()=>{
  const r=await createRuntime({delegates:{helper:classifyTool(args=>"helped "+args[0],["delegate"])}}).run(wrap(
    "DELEGATE [helper: task]\nVERIFY [last == helped task]"));
  assert.equal(r.status,"DONE");
});
test("snapshot and restore memory",async()=>{
  const rt=createRuntime({tools:demoTools});
  await rt.run(wrap("REMEMBER [k: v]\nACT [echo: x]\nVERIFY [last == x]"));
  const snap=rt.snapshot();
  const rt2=createRuntime({tools:demoTools}); rt2.restore(snap);
  const r=await rt2.run(wrap("ACT [echo: y]\nVERIFY [last == y]"));
  assert.equal(r.memory.k,"v");
});
test("tool error is FAIL with trace, not crash",async()=>{
  const r=await createRuntime({tools:{boom:classifyTool(()=>{throw new Error("kaboom");},["compute"])}})
    .run(wrap("ACT [boom: x]\nVERIFY [last == x]"));
  assert.equal(r.status,"FAIL"); assert.match(r.reason,/kaboom/); assert.equal(r.traceValid,true);
});
test("same program same proof, deterministic",async()=>{
  const a=await createRuntime({tools:demoTools}).run(prog);
  const b=await createRuntime({tools:demoTools}).run(prog);
  assert.equal(a.proof,b.proof);
});
test("defect hunt: LINK is transitive",async()=>{
  const r=await createRuntime({tools:demoTools}).run(wrap(
    "REMEMBER [a: one]\nLINK [b = a]\nLINK [c = b]\nREMEMBER [a: two]\nACT [echo: x]\nVERIFY [last == x]"));
  assert.deepEqual([r.memory.a,r.memory.b,r.memory.c],["two","two","two"]);
});
test("defect hunt: hanging tool times out, FAIL not freeze",async()=>{
  const r=await createRuntime({tools:{hang:classifyTool(()=>new Promise(()=>{}),["compute"])},timeoutMs:30})
    .run(wrap("ACT [hang: x]\nVERIFY [last == x]"));
  assert.equal(r.status,"FAIL"); assert.match(r.reason,/timeout/);
});
