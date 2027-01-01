import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {createRuntime,compileToJs} from "../src/index.mjs";
test("stdlib example identical interpreter and codegen",async()=>{
  const t=fs.readFileSync("examples/stdlib.jerusalem","utf8");
  const r=await createRuntime({}).run(t);
  assert.equal(r.status,"DONE");
  assert.deepEqual(r.output,[100,12,55,2,76.75,"JERUSALEM!","60-70-85-92"]);
  assert.deepEqual(compileToJs(t).run().output,r.output);
});
test("defect regression: operator-looking strings are strings",async()=>{
  const prog=`ASL [creator: t]
GOAL [t]
HOLD [delete]
PRINT ["a" + "-" + "b"]
PRINT ["wow" + "!"]
REPORT [ledger, proof]`;
  const r=await createRuntime({}).run(prog);
  assert.deepEqual(r.output,["a-b","wow!"]);
  assert.deepEqual(compileToJs(prog).run().output,r.output);
});
