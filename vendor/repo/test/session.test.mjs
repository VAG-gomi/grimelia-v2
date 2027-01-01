import test from "node:test";
import assert from "node:assert/strict";
import {createSession,demoTools,compactTokenCount} from "../src/index.mjs";
test("session header paid once, every task still proofed",async()=>{
  const s=createSession({tools:demoTools});
  for(let i=1;i<=20;i++){
    const r=await s.run(`SET [x = ${i} + 1]\nPRINT [x]\nVERIFY [x == ${i+1}]`);
    assert.equal(r.status,"DONE"); assert.equal(r.traceValid,true);
  }
  const st=s.stats();
  assert.equal(st.runs,20);
  assert.ok(st.totalTokens<20*compactTokenCount(
    "ASL [creator: code task]\nGOAL [finish code work]\nHOLD [delete, spend, send]\nSET [x = 1 + 1]\nPRINT [x]\nVERIFY [x == 2]\nREPORT [ledger, proof]"),
    "session must beat paying full ceremony per task");
});
test("session body without gate still cannot skip validation",async()=>{
  const s=createSession({tools:demoTools});
  const r=await s.run("ACT [delete: everything]\nVERIFY [last == 1]");
  assert.notEqual(r.status,"DONE");
});
