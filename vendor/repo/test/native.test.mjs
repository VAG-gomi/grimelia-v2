import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";import os from "node:os";import path from "node:path";
import {execFileSync} from "node:child_process";
import {compileToC,createRuntime} from "../src/index.mjs";
const PROG=`ASL [creator: native]
GOAL [speed]
HOLD [delete, spend, send]
FN [fib n]
WHEN [n < 2]
RETURN [n]
END
RETURN [fib(n - 1) + fib(n - 2)]
END
SET [total = 0]
LOOP [i from 1 to 100000]
SET [total = total + i]
END
PRINT [total]
PRINT [fib(20)]
REPORT [ledger, proof]`;
test("native C identical to interpreter",async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"jeru-c-"));
  fs.writeFileSync(path.join(dir,"p.c"),compileToC(PROG));
  execFileSync("cc",["-O2",path.join(dir,"p.c"),"-o",path.join(dir,"p")]);
  const t0=performance.now();
  const out=execFileSync(path.join(dir,"p"),{encoding:"utf8"});
  const ms=performance.now()-t0;
  assert.equal(out,"5000050000\n6765\n");
  console.log(`native loop100k+fib20: ${ms.toFixed(1)}ms`);
  const r=await createRuntime({traceMode:"summary"}).run(PROG);
  assert.deepEqual(r.output,[5000050000,6765]);
});
