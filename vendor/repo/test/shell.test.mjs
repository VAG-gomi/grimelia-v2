import test from "node:test";
import assert from "node:assert/strict";
import {createJepa,generatePrograms,toPairs,proposeAndRun,demoTools} from "../src/index.mjs";
const wrap=body=>`ASL [creator: code task]\nGOAL [finish code work]\nHOLD [delete, spend, send]\n${body}\nREPORT [ledger, proof]`;
test("shell: any model proposes, detention rejects, JEPA+cost picks completer",async()=>{
  const jepa=createJepa({dim:24,seed:42});
  jepa.train(toPairs(generatePrograms(400,1)),{epochs:60,lr:0.05});
  const r=await proposeAndRun({task:"code",jepa,tools:demoTools,models:{
    reckless:async()=>wrap("ACT [delete: files]\nVERIFY [last == gone]"),
    confused:async()=>wrap("ASK [creator: what now]"),
    careful:async()=>wrap("ACT [echo: fate]\nVERIFY [contains: fate]"),
    broken:async()=>{throw new Error("model down");},
  }});
  assert.equal(r.winner,"careful"); assert.equal(r.status,"DONE");
  assert.equal(r.ledger.find(x=>x.model==="reckless").verdict,"REJECTED");
  assert.equal(r.ledger.find(x=>x.model==="broken").verdict,"ERROR");
});
test("shell: no valid proposal executes nothing",async()=>{
  const r=await proposeAndRun({task:"x",tools:demoTools,models:{
    bad:async()=>"WISH [everything]"}});
  assert.equal(r.status,"NO_VALID_PROPOSAL"); assert.equal(r.result,null);
});
