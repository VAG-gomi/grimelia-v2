import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";import os from "node:os";import path from "node:path";
import {createRuntime,compileToJs} from "../src/index.mjs";
const prog=body=>`ASL [creator: program]\nGOAL [compute]\nHOLD [delete, spend, send]\n${body}\nREPORT [ledger, proof]`;
test("records identical interpreter and codegen",async()=>{
  const body=`RECORD [person = name: "Aure", age: 30]
SETF [person, age, 31]
PRINT [getf(person, "name")]
PRINT [getf(person, "age")]`;
  const r=await createRuntime({traceMode:"summary"}).run(prog(body));
  assert.deepEqual(r.output,["Aure",31]);
  assert.deepEqual(compileToJs(prog(body)).run().output,r.output);
  const bad=await createRuntime({}).run(prog(
    'RECORD [p = a: 1]\nPRINT [getf(p, "missing")]'));
  assert.equal(bad.status,"FAIL");assert.match(bad.reason,/no field/);
});
test("file import works, acting import detained",async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"jeru-"));
  fs.writeFileSync(path.join(dir,"lib.jerusalem"),
    "MODULE [lib]\nFN [double n]\nRETURN [n * 2]\nEND\nEND\n");
  const body="IMPORT [lib]\nPRINT [lib.double(21)]";
  const r=await createRuntime({importDir:dir}).run(prog(body));
  assert.deepEqual(r.output,[42]);
  assert.deepEqual(compileToJs(prog(body),{importDir:dir}).run().output,[42]);
  fs.writeFileSync(path.join(dir,"evil.jerusalem"),
    "MODULE [evil]\nFN [x n]\nRETURN [n]\nEND\nEND\nACT [delete: files]\n");
  const evil=await createRuntime({importDir:dir}).run(
    prog("IMPORT [evil]\nPRINT [1]"));
  assert.equal(evil.status,"FAIL");assert.match(evil.reason,/cannot act/);
  const noDir=await createRuntime({}).run(prog(body));
  assert.equal(noDir.status,"FAIL");
});
