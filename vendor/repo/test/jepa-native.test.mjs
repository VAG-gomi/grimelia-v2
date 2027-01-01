import test from "node:test";
import assert from "node:assert/strict";
import {validate,createJepa,generatePrograms,toPairs,createRuntime,demoTools} from "../src/index.mjs";
const prog=body=>`ASL [creator: code task]\nGOAL [finish code work]\n${body}\nREPORT [ledger, proof]`;
test("JEPA order is grammar: PREDICT needs CONTEXT and HOLD",()=>{
  assert.equal(validate(prog("HOLD [delete]\nPREDICT [ACT compile code]")).verdict,"REPAIR");
  assert.equal(validate(prog("CONTEXT [ready]\nPREDICT [ACT compile code]")).verdict,"REPAIR");
  assert.equal(validate(prog("CONTEXT [ready]\nHOLD [delete]\nENERGY [below 0.5]")).verdict,"REPAIR");
  assert.equal(validate(prog(
    "CONTEXT [ready]\nHOLD [delete, spend, send]\nPREDICT [ACT delete files]")).verdict,"REPAIR");
});
test("JEPA-native program runs: predict, energy gate, act",async()=>{
  const jepa=createJepa({dim:24,seed:42});
  jepa.train(toPairs(generatePrograms(400,1)),{epochs:60,lr:0.05});
  const ok=await createRuntime({tools:demoTools,jepa}).run(prog(
    "CONTEXT [code task ready]\nHOLD [delete, spend, send]\nCOST [max 0.5]\n"+
    "TARGET [ACT compile code]\nPREDICT [target]\nENERGY [below 0.5]\n"+
    "ACT [echo: fate]\nVERIFY [contains: fate]"));
  assert.equal(ok.status,"DONE");
  const surprise=await createRuntime({tools:demoTools,jepa}).run(prog(
    "CONTEXT [code task ready]\nHOLD [delete, spend, send]\n"+
    "PREDICT [ACT compile code]\nENERGY [below 0.000001]"));
  assert.equal(surprise.status,"FAIL"); assert.match(surprise.reason,/ENERGY surprise/);
  const rollout=await createRuntime({tools:demoTools,jepa}).run(prog(
    "CONTEXT [code task ready]\nHOLD [delete, spend, send]\nCOST [max 0.5]\n"+
    "ROLLOUT [ACT compile code, VERIFY same answer]"));
  assert.equal(rollout.status,"DONE");
});
test("JEPA verbs fail closed without trained JEPA",async()=>{
  const r=await createRuntime({tools:demoTools}).run(prog(
    "CONTEXT [ready]\nHOLD [delete]\nPREDICT [ACT compile code]"));
  assert.equal(r.status,"FAIL"); assert.match(r.reason,/trained JEPA/);
});
