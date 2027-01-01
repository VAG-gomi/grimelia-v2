import test from "node:test";import assert from "node:assert";import fs from "node:fs";
import {checkTypes,createRuntime,classifyTool,doctor} from "../src/index.mjs";
import {runJerusalem} from "../browser/index.mjs";
const H="ASL [creator: eco]\nGOAL [x]\nHOLD [delete, spend, send]\n";
test("types: infer and flag",()=>{
  assert.equal(checkTypes(H+"SET [x = 1]\nSET [y = x + 2]\nREPORT [ledger, proof]").ok,true);
  // Hunt3 A11: string + number is legal concatenation (spec), so
  // the checker must not flag it; string - number is arithmetic.
  assert.equal(checkTypes(H+'SET [s = "hi"]\nSET [y = s + 1]\nREPORT [ledger, proof]').ok,true);
  const bad=checkTypes(H+'SET [s = "hi"]\nSET [y = s - 1]\nREPORT [ledger, proof]');
  assert.equal(bad.ok,false);assert.ok(bad.errors.length);
});
test("async classified tool awaited",async()=>{
  const tools={fetchscore:classifyTool(async()=>42,["read"])};
  const r=await createRuntime({tools}).run(H+"ACT [fetchscore: now]\nVERIFY [last == 42]\nREPORT [ledger, proof]");
  assert.equal(r.status,"DONE");
});
test("ecosystem example + browser entry + editor polish",async()=>{
  const src=fs.readFileSync("examples/ecosystem.jerusalem","utf8");
  const r=await createRuntime({tools:{}}).run(src);
  assert.equal(r.status,"DONE");assert.deepEqual(r.output,[90,30,4]);
  assert.deepEqual(runJerusalem(H+"SET [x = 2 + 3]\nPRINT [x]\nREPORT [ledger, proof]"),[5]);
  for(const f of ["editor/jerusalem.tmLanguage.json","editor/language-configuration.json"])
    assert.ok(JSON.parse(fs.readFileSync(f,"utf8")));
  assert.equal((await doctor(src)).debug,true);
});
