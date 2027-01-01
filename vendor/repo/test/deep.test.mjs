import test from "node:test";import assert from "node:assert";
import fs from "node:fs";import os from "node:os";import path from "node:path";
import {createHttpHost,createFileDb,trainLogistic,trainClassifier,
  signAuthToken,verifyAuthToken,checkTypes,createRuntime,compileToJs} from "../src/index.mjs";
const H="ASL [creator: deep]\nGOAL [x]\nHOLD [delete, spend, send]\n";
const prog=H+"SET [x = 40 + 2]\nPRINT [x]\nVERIFY [x == 42]\nREPORT [ledger, proof]";
test("auth token host: 401 without, DONE with, tamper/expired rejected",async()=>{
  const host=createHttpHost({routes:{"/answer":prog},authSecret:"s3cret"});
  const port=await host.listen();
  try{
    assert.equal((await fetch(`http://127.0.0.1:${port}/answer`)).status,401);
    const token=signAuthToken("shariya","s3cret");
    const r=await (await fetch(`http://127.0.0.1:${port}/answer`,
      {headers:{authorization:`Bearer ${token}`}})).json();
    assert.equal(r.status,"DONE");assert.deepEqual(r.output,[42]);assert.ok(r.proof);
    assert.equal(verifyAuthToken(token,"s3cret").sub,"shariya");
    assert.equal(verifyAuthToken(token+"x","s3cret"),null);
    assert.equal(verifyAuthToken(token,"wrong"),null);
    assert.equal(verifyAuthToken(signAuthToken("a","s3cret",{ttlSeconds:-1}),"s3cret"),null);
  }finally{await host.close();}
});
test("SQL-like query on file DB",()=>{
  const file=path.join(fs.mkdtempSync(path.join(os.tmpdir(),"jer-")),"db.json");
  const db=createFileDb(file);
  db.query("INSERT INTO orders (id, total, city) VALUES (1, 300, 'Cumilla')");
  db.query("INSERT INTO orders (id, total, city) VALUES (2, 50, 'Dhaka')");
  db.query("INSERT INTO orders (id, total, city) VALUES (3, 500, 'Cumilla')");
  assert.deepEqual(db.query("SELECT id, total FROM orders WHERE city = 'Cumilla' AND total > 100 ORDER BY total DESC"),
    [{id:3,total:500},{id:1,total:300}]);
  assert.deepEqual(db.query("SELECT * FROM orders ORDER BY id ASC LIMIT 1"),
    [{id:1,total:300,city:"Cumilla"}]);
  assert.equal(db.query("UPDATE orders SET total = 320 WHERE id = 1"),1);
  assert.equal(db.query("DELETE FROM orders WHERE total < 100"),1);
  assert.equal(createFileDb(file).count("orders"),2);
  assert.throws(()=>db.query("SELECT * FROM orders; DROP TABLE orders"),/one statement/);
  assert.throws(()=>db.query("SELECT * FROM orders JOIN x"),/unsupported/);
});
test("ML classification logistic + centroid",()=>{
  const log=trainLogistic([[0],[1],[2],[3],[4],[5]],[0,0,0,1,1,1]);
  assert.equal(log.predict(5),1);assert.equal(log.predict(0),0);
  assert.equal(log.accuracy,1);assert.ok(log.predictProba(5)>0.5);
  assert.throws(()=>trainLogistic([[0],[1]],[0,2]),/0\/1/);
  const clf=trainClassifier([[0,0],[0,1],[1,0],[9,9],[9,8],[8,9]],
    ["small","small","small","big","big","big"]);
  assert.equal(clf.predict([0,0]),"small");assert.equal(clf.predict([8,8]),"big");
  assert.equal(clf.accuracy,1);
});
test("interfaces checker with extends conformance",()=>{
  const decl=H+"INTERFACE [Shape = area: number, name: string]\n"+
    "INTERFACE [Named extends Shape = label: string]\n";
  assert.equal(checkTypes(decl+'RECORD [p: Shape = area: 30, name: "box"]\nREPORT [ledger, proof]').ok,true);
  assert.equal(checkTypes(decl+'RECORD [p: Named = area: 30, name: "box", label: "b"]\nREPORT [ledger, proof]').ok,true);
  assert.equal(checkTypes(decl+'RECORD [p: Shape = area: 30]\nREPORT [ledger, proof]').ok,false);
  assert.equal(checkTypes(decl+'RECORD [p: Shape = area: "big", name: "box"]\nREPORT [ledger, proof]').ok,false);
  assert.equal(checkTypes(decl+'RECORD [p: Shape = area: 30, name: "box", extra: 1]\nREPORT [ledger, proof]').ok,false);
  assert.equal(checkTypes(decl+'RECORD [p: Nope = area: 30]\nREPORT [ledger, proof]').ok,false);
  const r=checkTypes(decl+'RECORD [p: Named = area: 30, name: "box", label: "b"]\nSETF [p, area, "x"]\nREPORT [ledger, proof]');
  assert.equal(r.ok,false);
});
test("interface program runs interpreter and codegen",async()=>{
  const src=H+"INTERFACE [Shape = area: number, name: string]\n"+
    'RECORD [p: Shape = area: 30, name: "box"]\nPRINT [getf(p, "area")]\nVERIFY [getf(p, "area") == 30]\nREPORT [ledger, proof]';
  const r=await createRuntime({tools:{}}).run(src);
  assert.equal(r.status,"DONE");assert.deepEqual(r.output,[30]);
  assert.deepEqual(compileToJs(src).run().output,[30]);
});
test("self-host structural parser DONE",async()=>{
  const src=fs.readFileSync("selfhost/parser2.jerusalem","utf8");
  const r=await createRuntime({tools:{}}).run(src);
  assert.equal(r.status,"DONE");assert.deepEqual(r.output,[1,0,2]);assert.ok(r.proof);
});
