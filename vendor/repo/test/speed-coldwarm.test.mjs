import {test} from "node:test";
import assert from "node:assert/strict";
import {compileToJs} from "../src/codegen.mjs";
import {runFast} from "../src/fast.mjs";
const prog=b=>`ASL [creator: speed]\nGOAL [speed]\nHOLD [delete, spend, send]\n${b}\nREPORT [ledger, proof]`;
const LOOP=prog("SET [s = 0]\nLOOP [i from 1 to 100000]\nSET [s = s + i]\nEND\nPRINT [s]");
const FIB=prog("FN [fib n]\nWHEN [n < 2]\nRETURN [n]\nELSE\nRETURN [fib(n - 1) + fib(n - 2)]\nEND\nEND\nPRINT [fib(20)]");

test("coldwarm: generated code emits only referenced helpers/builtins",()=>{
  const loop=compileToJs(LOOP);
  assert.ok(loop.code.length<3000,`loop code ${loop.code.length} bytes`);
  assert.ok(!loop.code.includes("__needList"));
  assert.ok(!loop.code.includes("upper"));
  assert.deepEqual(loop.run().output,[5000050000]);
  const fib=compileToJs(FIB);
  assert.ok(fib.code.length<4000,`fib code ${fib.code.length} bytes`);
  assert.deepEqual(fib.run().output,[6765]);
  // Referenced builtins are present and work; shadowed builtin wins.
  const uses=prog('LIST [xs = 3, 1]\nPRINT [len(xs)]\nPRINT [upper("a")]');
  assert.deepEqual(runFast(uses).output,[2,"A"]);
  const shadow=prog("FN [len x]\nRETURN [99]\nEND\nLIST [xs = 1]\nPRINT [len(xs)]");
  assert.deepEqual(runFast(shadow).output,[99]);
  assert.throws(()=>runFast(prog("PRINT [nosuchvar]")),/unknown variable/);
});

test("coldwarm: batched step cap keeps exact steps and still detains",()=>{
  assert.equal(compileToJs(LOOP).run().steps,100000);
  const wh=prog("SET [i = 0]\nLOOP [while i < 2500]\nSET [i = i + 1]\nEND\nPRINT [i]");
  const r=runFast(wh);assert.deepEqual(r.output,[2500]);assert.equal(r.steps,2500);
  // RETURN from inside a loop syncs the partial batch.
  const ret=prog("FN [f n]\nLOOP [i from 1 to 100000]\nWHEN [i == 1500]\nRETURN [i]\nEND\nEND\nRETURN [0]\nEND\nPRINT [f(0)]");
  const rr=runFast(ret);assert.deepEqual(rr.output,[1500]);assert.equal(rr.steps,1500);
  // Nested loops: exact total.
  const nest=prog("SET [s = 0]\nLOOP [i from 1 to 10]\nLOOP [j from 1 to 10]\nSET [s = s + 1]\nEND\nEND\nPRINT [s]");
  const nr=runFast(nest);assert.deepEqual(nr.output,[100]);assert.equal(nr.steps,110);
  assert.throws(()=>compileToJs(LOOP,{maxSteps:5000}).run(),/step cap exceeded/);
  assert.throws(()=>compileToJs(prog("LOOP [while true]\nSET [x = 1]\nEND"),{maxSteps:5000}).run(),/step cap exceeded/);
  // Refuter REAL-1/2: sync points must check, nesting/recursion
  // of sub-1024 loops must not bypass the cap (incl. default).
  assert.throws(()=>compileToJs(prog("LOOP [i from 1 to 1000]\nSET [x = i]\nEND\nPRINT [x]"),{maxSteps:500}).run(),/step cap exceeded/);
  assert.throws(()=>compileToJs(prog("LOOP [i from 1 to 1]\nSET [x = i]\nEND\nPRINT [x]"),{maxSteps:0}).run(),/step cap exceeded/);
  assert.throws(()=>compileToJs(prog("LOOP [i from 1 to 100]\nLOOP [j from 1 to 1000]\nSET [x = j]\nEND\nEND\nPRINT [x]"),{maxSteps:5000}).run(),/step cap exceeded/);
  assert.throws(()=>compileToJs(prog("LOOP [i from 1 to 250]\nLOOP [j from 1 to 250]\nLOOP [k from 1 to 250]\nSET [x = k]\nEND\nEND\nEND\nPRINT [x]")).run(),/step cap exceeded/);
  assert.throws(()=>compileToJs(prog("FN [f n]\nLOOP [i from 1 to 1000]\nSET [x = i]\nEND\nRETURN [f(n + 1)]\nEND\nPRINT [f(0)]"),{maxSteps:5000}).run(),/step cap exceeded/);
});

test("coldwarm: loop variable semantics unchanged",()=>{
  const after=prog("LOOP [i from 1 to 3]\nPRINT [i]\nEND\nPRINT [i]");
  assert.deepEqual(runFast(after).output,[1,2,3,4]);
  const empty=prog("LOOP [i from 5 to 3]\nPRINT [i]\nEND\nPRINT [i]");
  assert.deepEqual(runFast(empty).output,[5]);
  const mutate=prog("SET [s = 0]\nLOOP [i from 1 to 3]\nSET [s = s + i]\nSET [i = 99]\nEND\nPRINT [s]\nPRINT [i]");
  assert.deepEqual(runFast(mutate).output,[6,4]);
});

test("coldwarm: pure-operand inline keeps type semantics",()=>{
  assert.deepEqual(runFast(prog('SET [s = "a"]\nPRINT [s + 1]')).output,["a1"]);
  assert.deepEqual(runFast(prog('SET [a = "x"]\nSET [b = "y"]\nPRINT [a < b]')).output,[true]);
  assert.throws(()=>runFast(prog("SET [a = 1]\nSET [b = 0]\nPRINT [a / b]")),/division by zero/);
  assert.throws(()=>runFast(prog('SET [a = "x"]\nPRINT [a - 1]')),/needs numbers/);
});

test("coldwarm: light package entries import without index",async()=>{
  const fast=await import("jerusalem-language/fast");
  assert.equal(typeof fast.runFast,"function");
  assert.deepEqual(fast.runFast(FIB).output,[6765]);
  const speed=await import("jerusalem-language/speed");
  assert.equal(typeof speed.createSpeedEngine,"function");
});
