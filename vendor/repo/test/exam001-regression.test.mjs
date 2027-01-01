import test from "node:test";import assert from "node:assert";
import {createRuntime,demoTools,compileToJs,verifyTrace,validate,doctor}
  from "../src/index.mjs";
import {runAuto} from "../src/fast.mjs";
// EXAM-001 (v0.38.0, commit 494d968) findings F-01..F-08 regression tests.
const wrap=b=>`ASL [creator: exam]\nGOAL [probe]\nHOLD [delete, spend, send]\n${b}\nREPORT [ledger, proof]`;
const runtime=b=>createRuntime({tools:demoTools}).run(wrap(b));

test("F-01 codegen unknown variable and arity throw like interpreter",async()=>{
  for(const [body,msg] of [
    ["PRINT [nope]",/unknown variable nope/],
    ["FN [f x y]\nRETURN [x + y]\nEND\nPRINT [f(1)]",/f expects 2 args, got 1/],
    ["FN [f x]\nRETURN [x]\nEND\nPRINT [f(1, 2, 3)]",/f expects 1 args, got 3/]]){
    const r=await runtime(body);
    assert.equal(r.status,"FAIL");assert.match(r.reason,msg);
    assert.throws(()=>compileToJs(wrap(body)).run(),msg);
    const a=await runAuto(wrap(body));
    assert.equal(a.status,"FAIL");assert.deepEqual(a.output,[]);
  }
});

test("F-02 loop bound fixed at entry in codegen",async()=>{
  const body="SET [n = 3]\nSET [s = 0]\nLOOP [i from 1 to n]\nSET [s = s + i]\nSET [n = 100]\nEND\nPRINT [s]";
  assert.deepEqual((await runtime(body)).output,[6]);
  assert.deepEqual(compileToJs(wrap(body)).run().output,[6]);
});

test("F-03 nested FN works and FN locals do not leak",async()=>{
  const nested="FN [outer x]\nFN [inner y]\nRETURN [y * 2]\nEND\nRETURN [inner(x) + 1]\nEND\nPRINT [outer(10)]";
  assert.deepEqual((await runtime(nested)).output,[21]);
  assert.deepEqual(compileToJs(wrap(nested)).run().output,[21]);
  const leak="FN [f x]\nSET [y = x + 1]\nRETURN [y]\nEND\nPRINT [f(5)]\nPRINT [y]";
  const r=await runtime(leak);
  assert.equal(r.status,"FAIL");assert.deepEqual(r.output,[6]);
  assert.throws(()=>compileToJs(wrap(leak)).run(),/unknown variable y/);
});

test("F-04 HOLD semantic synonym classes detained, tools not called",async()=>{
  for(const w of ["purchase","notify","drop","forward",
                  "purchases","notified","dropped","forwarding"])
    assert.equal(validate(wrap(`ACT [${w}: thing]\nVERIFY [true]`)).verdict,
      "REPAIR",w);
  let called=false;
  const tools={purchase:async()=>{called=true;return "done";}};
  const r=await createRuntime({tools})
    .run(wrap("ACT [purchase: thing]\nVERIFY [true]"));
  assert.notEqual(r.status,"DONE");assert.equal(called,false);
});

test("F-05 verifyTrace rejects empty and truncated traces",async()=>{
  const r=await runtime("PRINT [42]");
  assert.equal(r.status,"DONE");
  assert.equal(verifyTrace(r.trace,r.proof),true);
  assert.equal(verifyTrace(r.trace),true);
  assert.equal(verifyTrace(r.trace.slice(0,-1),r.proof),false);
  assert.equal(verifyTrace(r.trace.slice(0,-1)),false);
  assert.equal(verifyTrace([]),false);
  assert.equal(verifyTrace(null),false);
});

test("F-06 doctor reports invalid input instead of throwing",async()=>{
  for(const bad of ["garbage",""]){
    const d=await doctor(bad);
    assert.equal(d.format,false);assert.equal(typeof d.error,"string");
  }
});

test("F-07 runAuto falls back to runtime on deep recursion",async()=>{
  const body="FN [f n]\nWHEN [n <= 0]\nRETURN [0]\nEND\nRETURN [f(n - 1) + 1]\nEND\nPRINT [f(20000)]";
  const a=await runAuto(wrap(body));
  assert.equal(a.route,"runtime");assert.equal(a.status,"DONE");
  assert.deepEqual(a.output,[20000]);
});

test("F-08 &&/|| yield booleans in codegen like interpreter",async()=>{
  for(const [body,expected] of [["PRINT [1 || 0 && 0]",[true]],
                                ["PRINT [0 && nope]",[false]]]){
    assert.deepEqual((await runtime(body)).output,expected);
    assert.deepEqual(compileToJs(wrap(body)).run().output,expected);
  }
});
