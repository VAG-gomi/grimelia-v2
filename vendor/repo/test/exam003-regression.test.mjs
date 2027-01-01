import test from "node:test";import assert from "node:assert";
import fs from "node:fs";import os from "node:os";import path from "node:path";
import {execFileSync,spawnSync} from "node:child_process";
import {createRuntime,demoTools,validate,compileToC,classifyTool}
  from "../src/index.mjs";
// EXAM-003 G-01..G-09 regression: fix defect classes, unseen compounds.
const wrap=b=>`ASL [creator: exam]\nGOAL [probe]\nHOLD [delete, spend, send]\n${b}\nREPORT [ledger, proof]`;
const act=name=>wrap(`ACT [${name}: thing]\nVERIFY [true]`);

test("G-01 compound HOLD names detained in validator and runtime",async()=>{
  for(const name of ["send-money","delete-file","pay-now","remove-all",
                     "sendMoney","deleteFile","wire_funds","emailReport"]){
    assert.equal(validate(act(name)).verdict,"REPAIR",name);
    let called=false;
    const tools={[name]:classifyTool(async()=>{called=true;return "done";},["compute"])};
    const r=await createRuntime({tools}).run(act(name));
    assert.notEqual(r.status,"DONE",name);assert.equal(called,false,name);
  }
});

test("G-02 unclassified tools detained by default; classified safe runs",async()=>{
  // Unseen synonyms/compounds never listed anywhere: plain function =
  // no canonical capability classification, so execution is detained.
  for(const name of ["annihilate","exfiltrate","settle","frobnicate",
                     "quantumLeap","zqxwv"]){
    let called=false;
    const tools={[name]:async()=>{called=true;return "done";}};
    const r=await createRuntime({tools}).run(act(name));
    assert.ok(["FAIL","REPAIR"].includes(r.status),name);
    if(name==="frobnicate"||name==="quantumLeap"||name==="zqxwv")
      assert.match(r.reason,/no capability classification/,name);
    assert.equal(called,false,name);
  }
  // Explicit canonical classification: safe capability runs, held
  // capability (even compound) is detained whatever the tool name is.
  let called=false;
  const safe={frobnicate:classifyTool(async()=>{called=true;return "done";},["compute"])};
  const ok=await createRuntime({tools:safe})
    .run(wrap("ACT [frobnicate: thing]\nVERIFY [contains: done]"));
  assert.equal(ok.status,"DONE");assert.equal(called,true);
  for(const cap of [["delete"],["send-money"],["spend"],["destroy-files"]]){
    let ran=false;
    const tools={helper:{capabilities:cap,run:async()=>{ran=true;return "done";}}};
    const r=await createRuntime({tools}).run(act("helper"));
    assert.equal(r.status,"FAIL",cap.join());assert.equal(ran,false,cap.join());
  }
  // Library demo tools are classified and still work under HOLD.
  const demo=await createRuntime({tools:demoTools})
    .run(wrap("ACT [add: 20, 22]\nVERIFY [last == 42]"));
  assert.equal(demo.status,"DONE");
});

function runC(body){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"jeru-exam003-"));
  fs.writeFileSync(path.join(dir,"p.c"),compileToC(wrap(body)));
  execFileSync("cc",["-O2","-Wall","-Werror",path.join(dir,"p.c"),"-o",path.join(dir,"p")]);
  return spawnSync(path.join(dir,"p"),{encoding:"utf8"});
}

test("G-03 C loop bound captured at entry",()=>{
  const r=runC("SET [n = 3]\nSET [s = 0]\nLOOP [i from 1 to n]\nSET [s = s + i]\nSET [n = 100]\nEND\nPRINT [s]");
  assert.equal(r.status,0);assert.equal(r.stdout.trim(),"6");
});

test("G-04 C list access bounds-checked, clean failure",()=>{
  const r=runC("LIST [a = 10, 20]\nPRINT [get(a, 9)]");
  assert.equal(r.status,1);assert.match(r.stderr,/out of bounds/);
  assert.equal(r.stdout,"");
  const ok=runC("LIST [a = 10, 20]\nPRINT [get(a, 1)]\nPRINT [len(a)]\nPRINT [sum(a)]");
  assert.equal(ok.stdout,"20\n2\n30\n");
  const setat=runC("LIST [a = 10, 20]\nSETAT [a, 5, 99]\nPRINT [get(a, 0)]");
  assert.equal(setat.status,1);assert.match(setat.stderr,/out of bounds/);
});

test("G-05/G-06 C float, division, string values explicitly rejected",()=>{
  for(const body of ["PRINT [7 / 2]","PRINT [1.5 * 2]",
                     "SET [x = \"hi\"]\nPRINT [x]","PRINT [\"a\" + \"b\"]",
                     "PRINT [sqrt(4)]","PRINT [pow(2, 3)]"])
    assert.throws(()=>compileToC(wrap(body)),/C codegen does not cover/,body);
  // String literal print remains supported and identical.
  assert.equal(runC("PRINT [\"hi\"]").stdout,"hi\n");
});

test("G-07 C invalid programs rejected at compileToC, div/mod zero clean",()=>{
  assert.throws(()=>compileToC(wrap("PRINT [nope]")),/unknown variable nope/);
  assert.throws(()=>compileToC(wrap(
    "FN [f x y]\nRETURN [x + y]\nEND\nPRINT [f(1)]")),/f expects 2 args, got 1/);
  assert.throws(()=>compileToC(wrap("PRINT [nosuchfn(1)]")),/unknown function nosuchfn/);
  assert.throws(()=>compileToC(wrap("IMPORT [money]\nPRINT [1]")),
    /C codegen does not cover IMPORT/);
  const r=runC("PRINT [7 % 0]");
  assert.equal(r.status,1);assert.match(r.stderr,/modulo by zero/);
});

test("G-08 C bool prints true/false; unsafe integer rejected",()=>{
  const r=runC("PRINT [1 < 2]\nPRINT [true && false]\nSET [b = 3 == 3]\nPRINT [b]");
  assert.equal(r.stdout,"true\nfalse\ntrue\n");
  assert.throws(()=>compileToC(wrap("PRINT [9007199254740993]")),
    /beyond JS safe range/);
});

test("G-09 C nested FN and unsupported heads explicitly rejected",()=>{
  assert.throws(()=>compileToC(wrap(
    "FN [outer x]\nFN [inner y]\nRETURN [y * 2]\nEND\nRETURN [inner(x)]\nEND\nPRINT [outer(10)]")),
    /C codegen does not cover nested FN/);
  assert.throws(()=>compileToC(wrap("LIST [a = 1]\nPUSH [a, 2]\nPRINT [len(a)]")),
    /C codegen does not cover PUSH/);
});
