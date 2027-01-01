import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";import os from "node:os";import path from "node:path";
import {formatProgram,lintProgram,createRepl,createRuntime,
  fileTools,clockTools,compileToJs} from "../src/index.mjs";
const PROG=`ASL [creator: tooling]
GOAL [format me]
HOLD [delete, spend, send]
SHK @S [unknowns explicit]
WHEN [1 < 2]
PRINT ["yes"]
ELSE
PRINT ["no"]
END
REPORT [ledger, proof]`;
test("formatter indents blocks and is idempotent",()=>{
  const once=formatProgram(PROG);
  assert.match(once,/  PRINT \["yes"\]/);
  assert.equal(formatProgram(once),once);
});
test("linter warns unused variable and missing doubt",()=>{
  const w=lintProgram(PROG.replace("SHK @S [unknowns explicit]\n",
    "SET [unused = 5]\n"));
  assert.ok(w.some(x=>/never used/.test(x.message)));
  assert.ok(w.some(x=>/doubt/.test(x.message)));
  assert.deepEqual(lintProgram(PROG),[]);
});
test("repl runs on REPORT",async()=>{
  const repl=createRepl();
  for(const line of PROG.split("\n").slice(0,-1))
    assert.equal((await repl.feed(line)).waiting,true);
  const r=await repl.feed("REPORT [ledger, proof]");
  assert.equal(r.status,"DONE");assert.deepEqual(r.output,["yes"]);
});
test("file and clock tools detention-gated, json builtins",async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"jeru-files-"));
  const tools={...fileTools(dir),
    ...clockTools(()=>new Date("2026-12-27T00:00:00Z"))};
  const prog=`ASL [creator: files]
GOAL [write read today]
HOLD [delete, spend, send]
ACT [writefile: note.txt, fate locked]
VERIFY [contains: written]
ACT [readfile: note.txt]
VERIFY [contains: fate]
ACT [today:]
VERIFY [contains: 2026-12-27]
PRINT [tojson(fromjson('{"a": 1}'))]
REPORT [ledger, proof]`;
  const r=await createRuntime({tools}).run(prog);
  assert.equal(r.status,"DONE",r.reason);
  assert.deepEqual(r.output,['{"a":1}']);
  assert.throws(()=>fileTools(dir).readfile(["../escape.txt"]),/escapes/);
});
