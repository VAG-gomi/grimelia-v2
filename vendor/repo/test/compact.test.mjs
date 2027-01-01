import test from "node:test";
import assert from "node:assert/strict";
import {encodeCompact,decodeCompact,compactTokenCount} from "../src/index.mjs";
const PROG=`ASL [creator: math task]
GOAL [add numbers]
HOLD [delete, spend, send]
ACT [add: 20, 22]
VERIFY [last == 42]
REPORT [ledger, proof]`;
test("compact form round-trips exactly",()=>{
  assert.equal(decodeCompact(encodeCompact(PROG)),PROG);
});
test("compact tokens beat english form",()=>{
  const english="Please add the numbers 20 and 22 together using the add tool, do not delete spend or send anything, then verify the result equals 42 and report with proof.";
  const ratio=compactTokenCount(PROG)/english.split(/\s+/).length;
  assert.ok(ratio<=0.80,`ratio ${ratio}`);
});
