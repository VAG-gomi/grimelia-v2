import test from "node:test"; import assert from "node:assert";
import {validate} from "../src/validator.mjs";
const wrap=b=>`ASL [creator: exam]\nGOAL [exam]\nHOLD [delete]\n${b}\nREPORT [ledger, proof]`;
const bad=["", "GOAL [x]", wrap("WHEN [true]\nPRINT [1]"), wrap("PRINT [1]\nEND"),
 wrap("ELSE\nPRINT [1]"), wrap("FOO [bar]"), wrap("SET [x, 10]"), wrap("SET [x = ]"),
 wrap("LOOP [i from 1]"), wrap("FN [f]\nRETURN [1]"), wrap("SHK [no depth]"),
 "ASL [external: x]\nGOAL [x]\nHOLD [delete]\nACT [echo: hi]\nVERIFY [last == 1]\nREPORT [ledger, proof]",
 wrap("ACT [echo: hi]"), wrap("DELEGATE [h: t]"), "ASL [creator: x]\nGOAL [x]\nREPORT [no proof here]"];
test("phase3 invalid programs rejected, no crash",()=>{
  for(const p of bad)assert.equal(validate(p).verdict,"REPAIR",p.slice(0,40));});
test("phase3 deep nesting and large input",()=>{
  let deep=wrap("WHEN [true]\n".repeat(200)+"PRINT [1]\n"+"END\n".repeat(200));
  assert.equal(validate(deep).verdict,"PASS");
  let large=wrap("PRINT [1]\n".repeat(5000));
  assert.equal(validate(large).verdict,"PASS");});
