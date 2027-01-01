import test from "node:test";
import assert from "node:assert/strict";
import {compileToJs,runFast,warmFast,createRuntime} from "../src/index.mjs";
const prog=body=>`ASL [creator: speed]\nGOAL [speed]\nHOLD [delete, spend, send]\n${body}\nREPORT [ledger, proof]`;
test("speed codegen: promoted locals, direct calls, state reset",async()=>{
  const loop=prog("SET [s = 0]\nLOOP [i from 1 to 1000]\nSET [s = s + i]\nEND\nPRINT [s]");
  const c=compileToJs(loop);
  assert.deepEqual(c.run().output,[500500]);
  assert.deepEqual(c.run().output,[500500]); // reset, no leak
  assert.equal(c.run().vars.s,500500);
  const fib=prog("FN [fib n]\nWHEN [n < 2]\nRETURN [n]\nELSE\nRETURN [fib(n - 1) + fib(n - 2)]\nEND\nEND\nPRINT [fib(15)]");
  assert.deepEqual(compileToJs(fib).run().output,[610]);
  assert.deepEqual(compileToJs(fib).run().output,[610]);
});
test("speed codegen: no stale temp on short-circuit type check",()=>{
  const p=prog('SET [n = 1]\nLOOP [while n < 100]\nSET [n = n * 2]\nEND\nPRINT ["n=" + n]');
  assert.deepEqual(compileToJs(p).run().output,["n=128"]);
});
test("speed codegen: direct call only when definition cannot change",async()=>{
  // shadowed FN name: later SET wins, call must see the value
  const shadow=prog("FN [f x]\nRETURN [x + 1]\nEND\nSET [f = 5]\nPRINT [f]");
  assert.deepEqual(compileToJs(shadow).run().output,[5]);
  // call before definition must fail like interpreter
  const early=prog("PRINT [g(1)]\nFN [g x]\nRETURN [x]\nEND");
  assert.throws(()=>compileToJs(early).run(),/unknown variable g/);
  // conditional definition not taken: call must fail
  const cond=prog("WHEN [1 > 2]\nFN [h x]\nRETURN [x]\nEND\nEND\nPRINT [h(1)]");
  assert.throws(()=>compileToJs(cond).run(),/unknown variable h/);
  // depth cap preserved on direct recursion
  const deep=prog("FN [d n]\nRETURN [d(n + 1)]\nEND\nPRINT [d(0)]");
  assert.throws(()=>compileToJs(deep).run(),/call depth cap 1000/);
  // arity preserved
  const arity=prog("FN [a x]\nRETURN [x]\nEND\nPRINT [a(1, 2)]");
  assert.throws(()=>compileToJs(arity).run(),/expects 1 args, got 2/);
});
test("speed codegen: parity with interpreter on mixed shapes",async()=>{
  const bodies=[
    "SET [x = 3]\nFN [addx y]\nRETURN [x + y]\nEND\nPRINT [addx(4)]",
    "LIST [xs = 1, 2, 3]\nSET [t = 0]\nLOOP [i from 0 to 2]\nSET [t = t + get(xs, i)]\nEND\nPRINT [t]",
    'PRINT ["a" + 1 + 2]\nPRINT [1 + 2 + "a"]',
    "SET [n = 0]\nWHEN [n == 0]\nSET [n = 7]\nEND\nPRINT [n]",
  ];
  for(const b of bodies){
    const interp=await createRuntime({traceMode:"summary"}).run(prog(b));
    assert.deepEqual(compileToJs(prog(b)).run().output,interp.output,b);
  }
});
test("warmFast warms and returns cache size",()=>{
  const p=prog("PRINT [1 + 2]");
  assert.ok(warmFast([p])>=1);
  assert.deepEqual(runFast(p).output,[3]);
});
test("speed codegen: refuter regressions",async()=>{
  const cases=[
    // PRINT/LOOP inside hoisted FN (factory state)
    "FN [f x]\nPRINT [x]\nRETURN [x + 1]\nEND\nPRINT [f(4)]",
    "FN [f n]\nSET [s = 0]\nLOOP [i from 1 to n]\nSET [s = s + i]\nEND\nRETURN [s]\nEND\nPRINT [f(4)]",
    // param shadows top FN name: direct call must not fire
    "FN [f x]\nRETURN [x + 100]\nEND\nFN [g f]\nRETURN [f(1)]\nEND\nSET [h = abs]\nPRINT [g(h)]",
    // conditional loop var must stay unknown
    null,
    // constructor is not a builtin
    null,
  ];
  for(const b of cases.slice(0,3)){
    const interp=await createRuntime({traceMode:"summary"}).run(prog(b));
    assert.deepEqual(compileToJs(prog(b)).run().output,interp.output,b);
  }
  assert.throws(()=>compileToJs(prog("WHEN [1 > 2]\nLOOP [i from 1 to 3]\nPRINT [i]\nEND\nEND\nPRINT [i]")).run(),/unknown variable i/);
  assert.throws(()=>compileToJs(prog("WHEN [1 > 2]\nSET [constructor = 5]\nEND\nPRINT [constructor]")).run(),/unknown variable constructor/);
  // VERIFY last inside FN does not leak global state
  const v=prog("FN [g]\nVERIFY [last == 9]\nRETURN [1]\nEND\nSET [x = 9]\nPRINT [g()]");
  assert.deepEqual(compileToJs(v).run().output,[1]);
  assert.equal(globalThis.__last,undefined);
});
