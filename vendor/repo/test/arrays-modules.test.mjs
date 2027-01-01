import test from "node:test";
import assert from "node:assert/strict";
import {createRuntime,compileToJs} from "../src/index.mjs";
const prog=body=>`ASL [creator: program]\nGOAL [compute]\nHOLD [delete, spend, send]\n${body}\nREPORT [ledger, proof]`;
const BODY=`MODULE [math]
FN [square n]
RETURN [n * n]
END
END
LIST [scores = 10, 20, 30]
PUSH [scores, 40]
SETAT [scores, 0, 5]
PRINT [sum(scores)]
PRINT [len(scores)]
PRINT [get(scores, 2)]
PRINT [math.square(9)]`;
test("arrays and modules: interpreter and codegen identical",async()=>{
  const interp=await createRuntime({traceMode:"summary"}).run(prog(BODY));
  assert.equal(interp.status,"DONE");
  assert.deepEqual(interp.output,[95,4,30,81]);
  assert.deepEqual(compileToJs(prog(BODY)).run().output,interp.output);
});
test("arrays defect hunt: bounds checked both paths",async()=>{
  const bad=prog("LIST [a = 1, 2]\nPRINT [get(a, 5)]");
  const interp=await createRuntime({}).run(bad);
  assert.equal(interp.status,"FAIL");assert.match(interp.reason,/out of bounds/);
  assert.throws(()=>compileToJs(bad).run(),/out of bounds/);
  const badSet=await createRuntime({}).run(prog("LIST [a = 1]\nSETAT [a, 3, 9]"));
  assert.equal(badSet.status,"FAIL");
});
test("modules namespace: same fn name in two modules",async()=>{
  const body=`MODULE [a]
FN [value x]
RETURN [x + 1]
END
END
MODULE [b]
FN [value x]
RETURN [x + 100]
END
END
PRINT [a.value(1)]
PRINT [b.value(1)]`;
  const interp=await createRuntime({traceMode:"summary"}).run(prog(body));
  assert.deepEqual(interp.output,[2,101]);
  assert.deepEqual(compileToJs(prog(body)).run().output,[2,101]);
});
