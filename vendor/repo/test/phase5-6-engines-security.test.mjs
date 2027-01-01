import test from "node:test"; import assert from "node:assert";
import fs from "node:fs"; import {execFileSync} from "node:child_process";
import {createRuntime,demoTools,verifyTrace} from "../src/runtime.mjs";
import {compileToJs} from "../src/codegen.mjs";
import {compileToC} from "../src/codegen-c.mjs";
const wrap=b=>`ASL [creator: exam]\nGOAL [exam]\nHOLD [delete, spend, send]\n${b}\nREPORT [ledger, proof]`;
test("phase5 interpreter JS C identical",async()=>{
  const p=wrap("SET [t = 0]\nLOOP [i from 1 to 100]\nSET [t = t + i]\nEND\nPRINT [t]");
  const r=await createRuntime({tools:demoTools}).run(p);
  assert.deepEqual(r.output,[5050]);
  assert.deepEqual(compileToJs(p).run().output,[5050]);
  fs.writeFileSync("/tmp/phase5.c",compileToC(p));
  execFileSync("cc",["-O2","/tmp/phase5.c","-o","/tmp/phase5"]);
  assert.equal(execFileSync("/tmp/phase5").toString().trim(),"5050");});
test("phase6 security boundaries",async()=>{
  let ran=false;
  const tools={cleanup:{capabilities:["delete"],run:async()=>{ran=true;}}};
  const r=await createRuntime({tools}).run(wrap("ACT [cleanup: x]\nVERIFY [last == 1]"));
  assert.equal(r.status,"FAIL"); assert.equal(ran,false);
  const f=await createRuntime({tools:demoTools}).run(wrap("ACT [echo: a]\nVERIFY [contains: zzz]"));
  assert.equal(f.status,"FAIL"); assert.equal(verifyTrace(f.trace,f.proof),true);});
