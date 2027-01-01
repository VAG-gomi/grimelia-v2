import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";import os from "node:os";import path from "node:path";
import {createIdentity,publishPackage,installPackage,debugProgram,
  createRuntime} from "../src/index.mjs";
test("package dependencies resolve and install",async()=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),"jeru-dep-"));
  const registryDir=path.join(base,"registry");
  const installDir=path.join(base,"packages");
  const id=createIdentity();
  publishPackage({name:"base",version:"1.2.0",registryDir,identity:id,
    source:"MODULE [base]\nFN [double n]\nRETURN [n * 2]\nEND\nEND\n"});
  publishPackage({name:"top",version:"1.0.0",registryDir,identity:id,
    dependencies:{base:"^1.0.0"},
    source:"IMPORT [base]\nMODULE [top]\nFN [quad n]\nRETURN [base.double(base.double(n))]\nEND\nEND\n"});
  const r=installPackage({name:"top",version:"1.0.0",registryDir,installDir});
  assert.equal(r.dependencies.length,1);
  assert.ok(fs.existsSync(path.join(installDir,"base.jerusalem")));
  const prog=`ASL [creator: dep proof]
GOAL [use dependency]
HOLD [delete, spend, send]
IMPORT [top]
PRINT [top.quad(5)]
REPORT [ledger, proof]`;
  const run=await createRuntime({importDir:installDir}).run(prog);
  assert.deepEqual(run.output,[20]);
});
test("debugger returns walkable steps",async()=>{
  const d=await debugProgram(`ASL [creator: debug]
GOAL [trace]
HOLD [delete]
SET [x = 42]
PRINT [x]
REPORT [ledger, proof]`);
  assert.equal(d.status,"DONE");
  assert.ok(d.steps.some(s=>s.head==="PRINT"&&s.result==="42"));
});
