import test from "node:test";
import assert from "node:assert/strict";
import {createSpeedPhysics,compileNative,benchmarkNs,benchmarkPhysics,runFast}
  from "../src/index.mjs";
const prog=body=>`ASL [creator: speed]\nGOAL [speed]\nHOLD [delete, spend, send]\n${body}\nREPORT [ledger, proof]`;
const LOOP=prog("SET [s = 0]\nLOOP [i from 1 to 1000]\nSET [s = s + i]\nEND\nPRINT [s]");
const FIB=prog("FN [fib n]\nWHEN [n < 2]\nRETURN [n]\nELSE\nRETURN [fib(n - 1) + fib(n - 2)]\nEND\nEND\nPRINT [fib(15)]");

test("physics: precompute then hit, parity with runFast",()=>{
  const p=createSpeedPhysics();
  const pre=p.precompute(LOOP);
  assert.equal(pre.cache,"precomputed");
  assert.deepEqual(pre.output,runFast(LOOP).output);
  const hit=p.run(LOOP);
  assert.equal(hit.cache,"hit");
  assert.deepEqual(hit.output,[500500]);
  assert.equal(p.stats().hits,1);
  assert.equal(p.run(FIB).cache,"miss");
  assert.deepEqual(p.run(FIB).output,[610]);
});

test("physics refuter: caller mutation cannot poison cache",()=>{
  const p=createSpeedPhysics();
  const list=prog("LIST [xs = 1, 2, 3]\nPRINT [xs]");
  const first=p.run(list);
  first.output[0].push(999);
  if(first.vars.xs)first.vars.xs.push(999);
  const second=p.run(list);
  assert.equal(second.cache,"hit");
  assert.deepEqual(second.output,runFast(list).output);
});

test("physics refuter: side-effect heads refused, never stale-served",()=>{
  const p=createSpeedPhysics();
  assert.throws(()=>p.run(prog("ACT [spend 5]")),/does not cache ACT|gate blocked/);
  assert.throws(()=>p.precompute(prog("IMPORT [money]\nPRINT [1]")),/does not cache IMPORT/);
  assert.throws(()=>p.run("PRINT [1]"),/gate blocked/);
  assert.throws(()=>createSpeedPhysics({maxEntries:0}),/maxEntries/);
});

test("physics: LRU bound evicts oldest",()=>{
  const p=createSpeedPhysics({maxEntries:2});
  const a=prog("PRINT [1]"),b=prog("PRINT [2]"),c=prog("PRINT [3]");
  p.run(a);p.run(b);p.run(c);
  assert.equal(p.has(a),false);
  assert.equal(p.stats().evictions,1);
  assert.equal(p.run(c).cache,"hit");
});

test("physics: predict + prefetch pays before ask, wrong guess harmless",()=>{
  const p=createSpeedPhysics();
  const a=prog("PRINT [1]"),b=prog("PRINT [2]");
  p.run(a);p.run(b);p.run(a);p.run(b);p.run(a);
  const pred=p.predictNext();
  assert.equal(pred.text,b);
  assert.equal(pred.probability,1);
  p.clear();
  p.run(a);p.run(b);p.run(a);p.run(b);p.run(a);
  // evict b by filling, then prefetch must recompute it early
  const q=createSpeedPhysics({maxEntries:1});
  q.run(a);q.run(b);q.run(a);q.run(b);q.run(a);
  assert.equal(q.has(b),false);
  const pre=q.prefetchNext();
  assert.equal(pre.prefetched,true);
  assert.equal(q.run(b).cache,"hit");
  assert.equal(q.stats().predictionAccuracy,1);
});

test("physics: benchmarkNs honest sink and validation",()=>{
  let n=0;
  const r=benchmarkNs(()=>++n,{reps:100,batches:3,warmup:10,label:"inc"});
  assert.ok(r.medianNs>0&&r.sink>0);
  assert.throws(()=>benchmarkNs(null),/function/);
  assert.throws(()=>benchmarkNs(()=>1,{reps:0}),/reps/);
});

test("physics: native compile path parity, subset rejection explicit",async()=>{
  const n=await compileNative(FIB);
  try{
    const r=await n.run();
    assert.deepEqual(r.output,[610]);
    assert.ok(n.compileMs>0&&r.runMs>0);
  }finally{await n.dispose();}
  await assert.rejects(()=>compileNative(prog("SET [x = 1.5]\nPRINT [x]")),
    /C codegen does not cover|gate blocked/);
  await assert.rejects(()=>compileNative(FIB,{cc:"cc; rm -rf /"}),/plain compiler/);
});

test("physics: benchmarkPhysics table with honest bounds",async()=>{
  const r=await benchmarkPhysics(LOOP,{reps:500,nativeReps:5});
  assert.deepEqual(r.output,[500500]);
  assert.ok(r.cacheHit.medianNs>0);
  assert.ok(r.warmFast.medianNs>0);
  assert.equal(r.native.ok,true);
  assert.equal(r.native.outputMatches,true);
  assert.match(r.bound,/not compute/);
});

test("physics 100ns: flat hit clone isolation, caller owns mutable copy",()=>{
  const p=createSpeedPhysics();
  p.precompute(LOOP);
  const hit=p.run(LOOP);
  assert.equal(hit.cache,"hit");
  hit.output[0]=-1;hit.vars.s=-1;
  const again=p.run(LOOP);
  assert.deepEqual(again.output,[500500]);
  assert.equal(again.vars.s,500500);
});

test("physics 100ns: nested hit still deep-clones, no poison",()=>{
  const p=createSpeedPhysics();
  const list=prog("LIST [xs = 1, 2, 3]\nPRINT [xs]");
  p.precompute(list);
  const hit=p.run(list);
  hit.output[0].push(999);
  if(hit.vars.xs)hit.vars.xs.push(999);
  assert.deepEqual(p.run(list).output,runFast(list).output);
});

test("physics 100ns: clock eviction gives hit entry second chance",()=>{
  const p=createSpeedPhysics({maxEntries:2});
  const a=prog("PRINT [1]"),b=prog("PRINT [2]"),c=prog("PRINT [3]");
  p.run(a);p.run(b);p.run(a); // a hit, b cold
  p.run(c);                    // evicts b, not a
  assert.equal(p.has(a),true);
  assert.equal(p.has(b),false);
  assert.equal(p.has(c),true);
  const q=createSpeedPhysics({maxEntries:1});
  q.run(a);q.run(a);q.run(b);  // just-stored b never self-evicts
  assert.equal(q.has(b),true);
  assert.equal(q.run(b).cache,"hit");
});

test("physics 100ns: alternating hits exact prediction counting",()=>{
  const p=createSpeedPhysics();
  const a=prog("PRINT [1]"),b=prog("PRINT [2]");
  p.precompute(a);p.precompute(b);
  for(let i=0;i<50;i++){p.run(a);p.run(b);}
  const pred=p.predictNext(a);
  assert.equal(pred.text,b);
  assert.equal(pred.probability,1);
  assert.equal(p.run(b).cache,"hit");
  assert.equal(p.stats().predictionAccuracy,1);
  p.clear();
  assert.equal(p.run(a).cache,"miss"); // slot invalidated by clear
});
