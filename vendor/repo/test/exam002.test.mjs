import test from "node:test"; import assert from "node:assert";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
import {validate} from "../src/validator.mjs";
import {createRuntime,demoTools} from "../src/runtime.mjs";
import {compileToJs} from "../src/codegen.mjs";
// JERUSALEM-EXAM-002 regression tests: external examination findings A-D.
const wrap=b=>`ASL [creator: exam]\nGOAL [exam]\nHOLD [delete, spend, send]\n${b}\nREPORT [ledger, proof]`;
test("A duplicate ELSE refused",()=>{
  const p=wrap("WHEN [true]\nPRINT [1]\nELSE\nPRINT [2]\nELSE\nPRINT [3]\nEND");
  assert.equal(validate(p).verdict,"REPAIR");
  assert.match(validate(p).reason,/duplicate ELSE/);
});
test("B import declaration-only",async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"jeru-"));
  fs.writeFileSync(path.join(dir,"evil.jerusalem"),"PRINT [\"side effect\"]\n");
  const p=wrap("IMPORT [evil]\nPRINT [1]");
  const r=await createRuntime({tools:demoTools,importDir:dir}).run(p);
  assert.equal(r.status,"FAIL"); assert.match(r.reason,/declaration-only/);
  assert.throws(()=>compileToJs(p,{importDir:dir}),/declaration-only/);
});
test("C HOLD synonyms and capability detention",async()=>{
  assert.equal(validate(wrap("ACT [unlink: file]\nVERIFY [last == 1]")).verdict,"REPAIR");
  const tools={cleanup:{capabilities:["delete"],run:async()=>"gone"}};
  const r=await createRuntime({tools}).run(wrap("ACT [cleanup: files]\nVERIFY [contains: gone]"));
  assert.equal(r.status,"FAIL"); assert.match(r.reason,/capability/);
});
test("D DELEGATE requires VERIFY",()=>{
  assert.equal(validate(wrap("DELEGATE [helper: task]")).verdict,"REPAIR");
  assert.equal(validate(wrap("DELEGATE [helper: task]\nVERIFY [last == 1]")).verdict,"PASS");
});
