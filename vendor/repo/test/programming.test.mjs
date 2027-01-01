import test from "node:test";
import assert from "node:assert/strict";
import {validate,createRuntime,demoTools} from "../src/index.mjs";
const prog=body=>`ASL [creator: program]\nGOAL [compute]\nHOLD [delete, spend, send]\n${body}\nREPORT [ledger, proof]`;
test("programming: variables, expressions, print",async()=>{
  const r=await createRuntime({tools:demoTools}).run(prog(
    "SET [x = 20 + 22]\nSET [y = x * 2 - 4]\nPRINT [y]\nVERIFY [y == 80]"));
  assert.equal(r.status,"DONE");assert.deepEqual(r.output,[80]);
});
test("programming: loop, conditional, function recursion fib",async()=>{
  const r=await createRuntime({tools:demoTools}).run(prog(
    "FN [fib n]\nWHEN [n < 2]\nRETURN [n]\nEND\nRETURN [fib(n - 1) + fib(n - 2)]\nEND\n"+
    "SET [total = 0]\nLOOP [i from 1 to 10]\nSET [total = total + i]\nEND\n"+
    "SET [f = fib(15)]\nWHEN [total == 55]\nPRINT [f]\nELSE\nPRINT [0]\nEND\nVERIFY [f == 610]"));
  assert.equal(r.status,"DONE");assert.deepEqual(r.output,[610]);
});
test("programming: while loop and string concat",async()=>{
  const r=await createRuntime({tools:demoTools}).run(prog(
    'SET [n = 1]\nLOOP [while n < 100]\nSET [n = n * 2]\nEND\nPRINT ["n=" + n]\nVERIFY [n == 128]'));
  assert.equal(r.status,"DONE");assert.deepEqual(r.output,["n=128"]);
});
test("programming defect hunt: unbalanced, return outside, div zero, unknown var",async()=>{
  assert.equal(validate(prog("WHEN [true]\nPRINT [1]")).verdict,"REPAIR");
  assert.equal(validate(prog("RETURN [1]")).verdict,"REPAIR");
  assert.equal(validate(prog("ELSE\nPRINT [1]")).verdict,"REPAIR");
  const div=await createRuntime({}).run(prog("SET [x = 1 / 0]"));
  assert.equal(div.status,"FAIL");assert.match(div.reason,/division by zero/);
  const unk=await createRuntime({}).run(prog("PRINT [nope]"));
  assert.equal(unk.status,"FAIL");assert.match(unk.reason,/unknown variable/);
  const inf=await createRuntime({maxSteps:1000}).run(prog(
    "LOOP [while true]\nSET [x = 1]\nEND"));
  assert.equal(inf.status,"FAIL");assert.match(inf.reason,/step cap/);
});
