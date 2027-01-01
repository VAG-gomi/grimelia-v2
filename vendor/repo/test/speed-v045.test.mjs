import test from "node:test";
import assert from "node:assert/strict";
import {createSpeedEngine,benchmarkNativeCompute,runFast}
  from "../src/index.mjs";
const prog=body=>`ASL [creator: speed]\nGOAL [speed]\nHOLD [delete, spend, send]\n${body}\nREPORT [ledger, proof]`;
const FIB=prog("FN [fib n]\nWHEN [n < 2]\nRETURN [n]\nELSE\nRETURN [fib(n - 1) + fib(n - 2)]\nEND\nEND\nPRINT [fib(15)]");
const LOOP=prog("SET [s = 0]\nLOOP [i from 1 to 1000]\nSET [s = s + i]\nEND\nPRINT [s]");

test("v0.45 engine: cache route parity + hit",()=>{
  const e=createSpeedEngine({workers:2});
  assert.equal(e.run(FIB).cache,"miss");
  const hit=e.run(FIB);
  assert.equal(hit.cache,"hit");
  assert.deepEqual(hit.output,[610]);
  assert.equal(e.stats().workers,2);
  return e.close();
});

test("v0.45 engine: parallel parity, order kept, ACT refused",async()=>{
  const e=createSpeedEngine({workers:2});
  try{
    const texts=[FIB,LOOP,FIB,LOOP];
    const par=await e.runManyParallel(texts);
    assert.deepEqual(par.map(r=>r.output),
      texts.map(t=>runFast(t).output));
    assert.deepEqual(par.map(r=>r.index),[0,1,2,3]);
    assert.ok(par.every(r=>r.route==="parallel"&&r.wallNs>0));
    await assert.rejects(()=>e.runManyParallel([prog("ACT [spend 5]")]),
      /does not cache ACT|gate blocked/);
    await assert.rejects(()=>e.runManyParallel("nope"),/array/);
    assert.deepEqual(await e.runManyParallel([]),[]);
  }finally{await e.close();}
  await assert.rejects(()=>e.runManyParallel([FIB]),/closed/);
});

test("v0.45 refuter: parallel vars carry no functions, mutation safe",async()=>{
  const e=createSpeedEngine({workers:2});
  try{
    const list=prog("LIST [xs = 1, 2, 3]\nPRINT [xs]");
    const [r]=await e.runManyParallel([list]);
    r.output[0].push(999);
    const [again]=await e.runManyParallel([list]);
    assert.deepEqual(again.output,[[1,2,3]]);
    const [fib]=await e.runManyParallel([FIB]);
    assert.equal(typeof fib.vars.fib,"undefined");
  }finally{await e.close();}
  assert.throws(()=>createSpeedEngine({workers:0}),/workers/);
});

test("v0.45 native batch: compute ns/op, parity, validation",async()=>{
  const b=await benchmarkNativeCompute(FIB,{reps:50,batches:3});
  assert.deepEqual(b.output,[610]);
  assert.equal(b.route,"native-batch-compute");
  assert.ok(b.medianNsPerOp>0&&b.compileMs>0);
  const e=createSpeedEngine({workers:1});
  try{
    const n=await e.compileNative(LOOP);
    try{
      assert.deepEqual((await n.run()).output,[500500]);
      const batch=await n.runBatch(20,{batches:2});
      assert.ok(batch.medianNsPerOp>0);
      await assert.rejects(()=>n.runBatch(0),/reps/);
    }finally{await n.dispose();}
  }finally{await e.close();}
});

test("v0.45 refuter: parallel error surfaces, pool survives, -e parent",async()=>{
  const e=createSpeedEngine({workers:2});
  try{
    await assert.rejects(
      ()=>e.runManyParallel([prog("SET [x = 1 / 0]\nPRINT [x]")]),
      /division by zero/);
    assert.deepEqual(
      (await e.runManyParallel([prog("PRINT [7]")]))[0].output,[7]);
  }finally{await e.close();}
  // Workers must not inherit parent execArgv (node -e broke them).
  const {execFile}=await import("node:child_process");
  const code=`import {createSpeedEngine} from "./src/index.mjs";
    const p="ASL [creator: s]\\nGOAL [s]\\nHOLD [spend]\\nPRINT [7]\\nREPORT [ledger, proof]";
    const e=createSpeedEngine({workers:1});
    console.log((await e.runManyParallel([p]))[0].output[0]);
    await e.close();`;
  const out=await new Promise((resolve,reject)=>{
    execFile(process.execPath,["--input-type=module","-e",code],
      {cwd:new URL("..",import.meta.url).pathname},
      (err,stdout,stderr)=>err?reject(new Error(stderr)):resolve(stdout));
  });
  assert.equal(out.trim(),"7");
});

test("v0.45 refuter: concurrent runBatch, VERIFY-fail batch, close",async()=>{
  const e=createSpeedEngine({workers:1});
  try{
    const n=await e.compileNative(FIB);
    try{
      const rs=await Promise.all([n.runBatch(50),n.runBatch(50),n.runBatch(50)]);
      assert.ok(rs.every(r=>r.medianNsPerOp>0));
    }finally{await n.dispose();}
    const bad=prog("VERIFY [1 == 2]\nPRINT [1]");
    const nb=await e.compileNative(bad).catch(()=>null);
    if(nb){try{await assert.rejects(()=>nb.runBatch(10));}
      finally{await nb.dispose();}}
  }finally{await e.close();}
  assert.throws(()=>e.run(FIB),/closed/);
  await assert.rejects(()=>e.runManyParallel([]),/closed/);
});
