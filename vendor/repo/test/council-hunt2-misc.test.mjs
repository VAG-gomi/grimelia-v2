import test from "node:test";
import assert from "node:assert/strict";
import {lintProgram,checkTypes,createSession,doctor,completions,
  trainDecisionTree,trainRandomForest,trainMlp,evaluateClassifier}
  from "../src/index.mjs";

const H="ASL [creator: task]\nGOAL [g]\nHOLD [delete, spend, send]\n";
const prog=b=>`${H}${b}\nREPORT [ledger, proof]`;
const unused=(w,name)=>w.some(x=>x.message===`variable ${name} set but never used`);

test("20 lint: used variable is not warned, truly unused still is",()=>{
  assert.equal(unused(lintProgram(prog("SET [x = 1]\nPRINT [x]")),"x"),false);
  assert.equal(unused(lintProgram(prog("SET [x = 1]")),"x"),true);
  // A string literal or a longer identifier is not a use of x.
  assert.equal(unused(lintProgram(prog('SET [x = 1]\nPRINT ["x"]')),"x"),true);
  const w=lintProgram(prog("SET [x = 1]\nSET [xy = 2]\nPRINT [xy]"));
  assert.equal(unused(w,"x"),true);
  assert.equal(unused(w,"xy"),false);
  // RHS self-use counts as a use. (Annotated SET is checker-only syntax
  // the validator rejects, so lint never sees it in a PASS program.)
  assert.equal(unused(lintProgram(prog("SET [x = 1]\nSET [x = x + 1]")),"x"),false);
  // A record field name is not a variable use.
  assert.equal(unused(lintProgram(prog("SET [x = 1]\nRECORD [p = x: 2]")),"x"),true);
});

test("21 types: annotated reassignment cannot change declared type",()=>{
  const bad=checkTypes(prog('SET [x:number = 1]\nSET [x:string = "a"]\nPRINT [x]'));
  assert.equal(bad.ok,false);
  assert.equal(bad.types.x,"number");
  assert.ok(bad.errors.some(e=>/x/.test(e)&&/number/.test(e)&&/string/.test(e)));
  assert.equal(checkTypes(prog("SET [x:number = 1]\nSET [x:number = 2]")).ok,true);
  assert.equal(checkTypes(prog('SET [x = 1]\nSET [x:string = "a"]')).ok,false);
  assert.equal(checkTypes(prog('SET [x:number = 1]\nSET [x = "a"]')).ok,false);
  // Element-type annotation cannot be swapped either.
  assert.equal(checkTypes(prog(
    'LIST [xs: number = 1, 2]\nLIST [xs: string = "a"]')).ok,false);
  assert.equal(checkTypes(prog(
    "LIST [xs: number = 1, 2]\nLIST [xs: number = 3]")).ok,true);
});

test("22 session: REPORT-start body is not duplicated; stats only count runs",async()=>{
  const s=createSession();
  const r=await s.run("REPORT [ledger, proof]");
  assert.equal(r.status,"DONE",r.reason);
  const s2=createSession();
  const r2=await s2.run("  PRINT [1]\nREPORT [ledger, proof]");
  assert.equal(r2.status,"DONE",r2.reason);
  assert.deepEqual(r2.output,[1]);
  // REPORT inside a string is not a REPORT line; session appends the real one.
  const s3=createSession();
  const r3=await s3.run('SET [note = "REPORT"]\nPRINT [note]');
  assert.equal(r3.status,"DONE",r3.reason);
  assert.deepEqual(r3.output,["REPORT"]);

  const s4=createSession();
  await assert.rejects(()=>s4.run(123),e=>e instanceof TypeError&&/body must be a string/.test(e.message));
  assert.deepEqual(s4.stats(),{runs:0,headerTokens:s4.headerTokens,bodyTokens:0,
    totalTokens:s4.headerTokens});
  // Invalid body goes through the gate as REPAIR (a counted run), not a
  // token-counter throw before the gate.
  const r4=await s4.run("garbage");
  assert.equal(r4.status,"REPAIR");
  assert.equal(s4.stats().runs,1);
});

test("23 completions: prefix/document position is real; doctor checks it for real",async()=>{
  assert.deepEqual(completions("VE"),["VERIFY"]);
  assert.deepEqual(completions("pri"),["PRINT"]);
  assert.ok(completions("").includes("REPORT"));
  const p=prog("PRINT [1]");
  // Cursor on a fresh / partial next line completes heads.
  assert.deepEqual(completions(p+"\nPRI"),["PRINT"]);
  assert.ok(completions(p+"\n").includes("REPORT"));
  // Cursor after a complete REPORT frame is not a head position.
  assert.deepEqual(completions(p),[]);
  assert.throws(()=>completions(42),
    e=>e instanceof TypeError&&/prefix must be a string/.test(e.message));
  assert.deepEqual(await doctor(p),
    {format:true,lint:true,debug:true,lsp:true,completions:true,explain:true});
  assert.equal((await doctor("garbage")).completions,false);
});

test("24 ML: labels 1 and \"1\" do not collide in probabilities",()=>{
  const X=[[0],[1],[0],[1]],y=[1,"1",1,"1"];
  const tree=trainDecisionTree(X,y);
  assert.equal(tree.predict([0]),1);
  assert.equal(tree.predict([1]),"1");
  assert.deepEqual(tree.predictProba([0]),{"number:1":1,"string:1":0});
  assert.deepEqual(tree.predictProba([1]),{"number:1":0,"string:1":1});
  // Non-colliding labels keep their plain keys.
  assert.deepEqual(trainDecisionTree([[0],[1]],[0,1]).predictProba([0]),
    {"0":1,"1":0});
  assert.equal(trainDecisionTree([[0],[1]],["low","high"]).predictProba([1]).high,1);

  const forest=trainRandomForest(X,y,{trees:15,seed:3});
  const fp=forest.predictProba([0]);
  assert.deepEqual(Object.keys(fp).sort(),["number:1","string:1"]);
  assert.ok(Math.abs(fp["number:1"]+fp["string:1"]-1)<1e-9);
  assert.ok([1,"1"].includes(forest.predict([0])));

  const mlp=trainMlp(X,y,{hidden:[4],epochs:50,seed:3});
  const mp=mlp.predictProba([0]);
  assert.deepEqual(Object.keys(mp).sort(),["number:1","string:1"]);
  assert.ok(Math.abs(mp["number:1"]+mp["string:1"]-1)<1e-9);
  assert.ok([1,"1"].includes(mlp.predict([0])));

  const ev=evaluateClassifier(y,y);
  assert.deepEqual(Object.keys(ev.perClass).sort(),["number:1","string:1"]);
  assert.equal(ev.perClass["number:1"].support,2);
  assert.equal(ev.perClass["string:1"].support,2);
  assert.equal(ev.macroF1,1);
});

test("24 ML: minSamplesSplit and MLP learning rate are validated",()=>{
  for(const bad of[-1,0,1,1.5,NaN,Infinity,"2"])
    assert.throws(()=>trainDecisionTree([[0],[1]],[0,1],{minSamplesSplit:bad}),
      /minSamplesSplit/,String(bad));
  assert.throws(()=>trainRandomForest([[0],[1]],[0,1],{minSamplesSplit:-1}),
    /minSamplesSplit/);
  assert.equal(trainDecisionTree([[0],[1]],[0,1],{minSamplesSplit:2}).predict([0]),0);
  // A split threshold above n is a valid stump, not an error.
  assert.equal(trainDecisionTree([[0],[1],[2]],[0,1,1],
    {minSamplesSplit:100}).predict([0]),1);

  for(const bad of[NaN,Infinity,0,-0.1,"0.2"])
    assert.throws(()=>trainMlp([[0],[1]],[0,1],{lr:bad}),/lr/,String(bad));
  // learningRate is an alias, not a silently ignored unknown option.
  assert.throws(()=>trainMlp([[0],[1]],[0,1],{learningRate:NaN}),/lr|learningRate/);
  const a=trainMlp([[0],[1]],[0,1],{hidden:[4],epochs:20,lr:0.1,seed:2});
  const b=trainMlp([[0],[1]],[0,1],{hidden:[4],epochs:20,learningRate:0.1,seed:2});
  assert.deepEqual(a.predictProba([0]),b.predictProba([0]));
  assert.throws(()=>trainMlp([[0],[1]],[0,1],{lr:0.1,learningRate:0.2}),
    /lr|learningRate/);
  // Unknown options fail closed instead of being silently ignored.
  assert.throws(()=>trainMlp([[0],[1]],[0,1],{learninRate:0.1}),/unknown option/);
  assert.throws(()=>trainDecisionTree([[0],[1]],[0,1],{minSampleSplit:2}),
    /unknown option/);
  assert.throws(()=>trainRandomForest([[0],[1]],[0,1],{tree:3}),/unknown option/);
});
