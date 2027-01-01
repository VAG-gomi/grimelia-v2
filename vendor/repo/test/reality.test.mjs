import test from "node:test";import assert from "node:assert";
import fs from "node:fs";import os from "node:os";import path from "node:path";
import {createHttpHost,createFileDb,renderUi,trainLinear,runInWorker,checkTypes,createRuntime} from "../src/index.mjs";
const H="ASL [creator: reality]\nGOAL [x]\nHOLD [delete, spend, send]\n";
const prog=H+"SET [x = 40 + 2]\nPRINT [x]\nVERIFY [x == 42]\nREPORT [ledger, proof]";
test("real HTTP host serves Jerusalem program with proof",async()=>{
  const host=createHttpHost({routes:{"/answer":prog}});const port=await host.listen();
  try{const r=await (await fetch(`http://127.0.0.1:${port}/answer`)).json();
    assert.equal(r.status,"DONE");assert.deepEqual(r.output,[42]);assert.ok(r.proof);
    assert.equal((await fetch(`http://127.0.0.1:${port}/nope`)).status,404);
  }finally{await host.close();}
});
test("real file DB persists insert/find/update",()=>{
  const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"jer-")),"db.json");
  const db=createFileDb(file);db.insert("orders",{id:1,total:300});db.insert("orders",{id:2,total:50});
  assert.equal(db.update("orders",{id:1},{total:320}),1);
  assert.deepEqual(createFileDb(file).find("orders",{id:1}),[{id:1,total:320}]);
  assert.equal(db.count("orders"),2);
});
test("UI render escapes HTML",()=>{
  assert.equal(renderUi({tag:"main",attrs:{id:"a\"b"},children:[{tag:"h1",text:"<x>"}]}),
    '<main id="a&quot;b"><h1>&lt;x&gt;</h1></main>');
});
test("ML train/predict linear model",()=>{
  const m=trainLinear([1,2,3,4],[3,5,7,9]);
  assert.equal(m.predict(5),11);assert.equal(m.mse,0);
  assert.throws(()=>trainLinear([1,1],[2,2]),/zero variance/);
});
test("generics/classes-lite type annotations",()=>{
  assert.equal(checkTypes(H+"LIST [xs: number = 1, 2]\nPUSH [xs, 3]\nRECORD [p = age: 30]\nSETF [p, age, 31]\nREPORT [ledger, proof]").ok,true);
  assert.equal(checkTypes(H+'LIST [xs: number = 1, "a"]\nREPORT [ledger, proof]').ok,false);
  assert.equal(checkTypes(H+'LIST [xs: number = 1]\nPUSH [xs, "a"]\nREPORT [ledger, proof]').ok,false);
  assert.equal(checkTypes(H+'RECORD [p = age: 30]\nSETF [p, age, "old"]\nREPORT [ledger, proof]').ok,false);
  assert.equal(checkTypes(H+"RECORD [p = age: 30]\nSETF [p, height, 1]\nREPORT [ledger, proof]").ok,false);
  assert.equal(checkTypes(H+'SET [x: number = "s"]\nREPORT [ledger, proof]').ok,false);
});
test("worker thread runs Jerusalem program",async()=>{
  const r=await runInWorker(prog);
  assert.equal(r.status,"DONE");assert.deepEqual(r.output,[42]);assert.ok(r.proof);
});
test("self-host evaluator example DONE",async()=>{
  const src=fs.readFileSync("selfhost/evaluator.jerusalem","utf8");
  const r=await createRuntime({tools:{}}).run(src);
  assert.equal(r.status,"DONE");assert.deepEqual(r.output,[27]);
});
