import test from "node:test"; import assert from "node:assert";
import {createRuntime,demoTools} from "../src/runtime.mjs";
const wrap=b=>`ASL [creator: exam]\nGOAL [exam]\nHOLD [delete, spend, send]\n${b}\nREPORT [ledger, proof]`;
const run=async b=>(await createRuntime({tools:demoTools}).run(wrap(b)));
test("phase4 semantics",async()=>{
  assert.deepEqual((await run("SET [x = 10]\nSET [y = 20]\nPRINT [x + y]")).output,[30]);
  assert.deepEqual((await run("SET [x = 1]\nSET [x = x + 1]\nPRINT [x]")).output,[2]);
  assert.deepEqual((await run("FN [fib n]\nWHEN [n < 2]\nRETURN [n]\nEND\nRETURN [fib(n-1)+fib(n-2)]\nEND\nPRINT [fib(15)]")).output,[610]);
  assert.deepEqual((await run("LIST [xs = 3,1,2]\nPRINT [sum(xs)]\nPRINT [len(xs)]")).output,[6,3]);
  assert.deepEqual((await run('RECORD [p = age: 30]\nSETF [p, age, 31]\nPRINT [getf(p, "age")]')).output,[31]);
  const e=await run("PRINT [1 / 0]"); assert.equal(e.status,"FAIL");
  const u=await run("PRINT [missing]"); assert.equal(u.status,"FAIL");});
