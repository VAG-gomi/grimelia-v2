import test from "node:test";import assert from "node:assert";import fs from "node:fs";
import {createRuntime,demoTools} from "../src/runtime.mjs";
test("every std module imports and defines",async()=>{
  const mods=fs.readdirSync("std").filter(f=>f.endsWith(".jerusalem")).map(f=>f.replace(".jerusalem",""));
  assert.equal(mods.length,110);
  for(const m of mods){
    const p=`ASL [creator: stdlib exam]\nGOAL [import ${m}]\nHOLD [delete]\nIMPORT [${m}]\nPRINT [1]\nVERIFY [last == 1]\nREPORT [ledger, proof]`;
    const r=await createRuntime({tools:demoTools}).run(p);
    assert.equal(r.status,"DONE",m+": "+r.reason);}});
