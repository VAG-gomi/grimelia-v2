import test from "node:test";
import assert from "node:assert/strict";
import {createRuntime,compileToJs,explainError} from "../src/index.mjs";
const PROG=`ASL [creator: sss]
GOAL [library growth]
HOLD [delete, spend, send]
IMPORT [data]
IMPORT [reason]
LIST [xs = 1, 2, 3, 4, 5, 6]
PRINT [data.count_even(xs)]
PRINT [data.spread(xs)]
PRINT [reason.verdict(reason.confidence(9, 10))]
REPORT [ledger, proof]`;
test("new std modules identical both paths",async()=>{
  const r=await createRuntime({}).run(PROG);
  assert.deepEqual(r.output,[3,5,"strong"]);
  assert.deepEqual(compileToJs(PROG).run().output,[3,5,"strong"]);
});
test("error hints teach the fix",()=>{
  assert.match(explainError("HOLD required before ACT"),/Add HOLD/);
  assert.match(explainError("unknown variable x"),/SET/);
});
