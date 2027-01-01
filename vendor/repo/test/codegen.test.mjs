import test from "node:test";
import assert from "node:assert/strict";
import {createRuntime,compileToJs} from "../src/index.mjs";
const prog=body=>`ASL [creator: program]\nGOAL [compute]\nHOLD [delete, spend, send]\n${body}\nREPORT [ledger, proof]`;
test("codegen identical to interpreter on example shapes",async()=>{
  const bodies=[
    "SET [x = 20 + 22]\nPRINT [x * 2]",
    "SET [t = 0]\nLOOP [i from 1 to 100]\nSET [t = t + i]\nEND\nPRINT [t]",
    "FN [fib n]\nWHEN [n < 2]\nRETURN [n]\nEND\nRETURN [fib(n - 1) + fib(n - 2)]\nEND\nPRINT [fib(15)]",
    'SET [n = 1]\nLOOP [while n < 100]\nSET [n = n * 2]\nEND\nPRINT ["n=" + n]',
  ];
  for(const b of bodies){
    const interp=await createRuntime({traceMode:"summary"}).run(prog(b));
    assert.deepEqual(compileToJs(prog(b)).run().output,interp.output);
  }
});
test("codegen fuzz: 200 random arithmetic programs identical",async()=>{
  let seed=12345;const rand=()=>{seed=(seed*1103515245+12345)%2147483648;return seed/2147483648;};
  for(let k=0;k<200;k++){
    const a=Math.floor(rand()*50),b=Math.floor(rand()*20)+1,c=Math.floor(rand()*10);
    const body=`SET [x = ${a}]\nSET [y = x * ${b} + ${c}]\nLOOP [i from 1 to ${c + 1}]\nSET [y = y + i]\nEND\nWHEN [y > 100]\nPRINT [y]\nELSE\nPRINT [y * 2]\nEND`;
    const interp=await createRuntime({traceMode:"summary"}).run(prog(body));
    assert.deepEqual(compileToJs(prog(body)).run().output,interp.output,`case ${k}`);
  }
});
test("codegen refuses agent lines, interpreter remains truth",()=>{
  assert.throws(()=>compileToJs(prog("ACT [echo: hi]\nVERIFY [contains: hi]")),
    /does not cover ACT/);
});
