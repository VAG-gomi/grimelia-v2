import test from "node:test";import assert from "node:assert";
import fs from "node:fs";import os from "node:os";import path from "node:path";
import {trainDecisionTree,trainRandomForest,trainMlp,evaluateClassifier,
  trainTestSplit,crossValidate,trainLinear,trainLogistic,createShopApp}
  from "../src/index.mjs";
const ruleData=()=>{const X=[],y=[];
  for(let a=0;a<=10;a++)for(const b of [0,5,10]){X.push([a,b]);y.push(a>5?"high":"low");}
  return {X,y};};
test("decision tree learns rule, importance, proba",()=>{
  const {X,y}=ruleData();const m=trainDecisionTree(X,y);
  assert.equal(m.accuracy,1);assert.equal(m.predict([9,0]),"high");
  assert.equal(m.predict([1,10]),"low");assert.equal(m.featureImportance[0],1);
  assert.equal(m.predictProba([9,0]).high,1);
});
test("random forest deterministic seeded, oob, accuracy",()=>{
  const {X,y}=ruleData();
  const a=trainRandomForest(X,y,{trees:25,seed:7});
  const b=trainRandomForest(X,y,{trees:25,seed:7});
  assert.equal(a.accuracy,1);assert.ok(a.oobAccuracy>0.8);
  assert.deepEqual(a.predictProba([9,0]),b.predictProba([9,0]));
  assert.equal(a.predict([1,0]),"low");
});
test("MLP learns XOR (nonlinear), deterministic",()=>{
  const X=[[0,0],[0,1],[1,0],[1,1]],y=[0,1,1,0];
  const m=trainMlp(X,y,{hidden:[8],epochs:1000,seed:3});
  assert.equal(m.accuracy,1);assert.deepEqual(X.map(x=>m.predict(x)),y);
  const again=trainMlp(X,y,{hidden:[8],epochs:1000,seed:3});
  assert.deepEqual(m.predictProba([0,1]),again.predictProba([0,1]));
});
test("metrics split cross-validate",()=>{
  const e=evaluateClassifier([0,0,1,1],[0,1,1,1]);
  assert.equal(e.accuracy,0.75);assert.deepEqual(e.confusion.matrix,[[1,1],[0,2]]);
  assert.ok(e.macroF1>0.7);
  const {X,y}=ruleData();const s=trainTestSplit(X,y,{seed:2});
  assert.equal(s.XTrain.length+s.XTest.length,X.length);
  const cv=crossValidate((a,b)=>trainDecisionTree(a,b),
    [[0],[1],[2],[9],[10],[11]],[0,0,0,1,1,1],{folds:3});
  assert.equal(cv.meanAccuracy,1);
});
test("ML invalid data fails closed incl NaN/Infinity",()=>{
  assert.throws(()=>trainDecisionTree([[0],[NaN]],[0,1]),/finite/);
  assert.throws(()=>trainRandomForest([[0],[Infinity]],[0,1]),/finite/);
  assert.throws(()=>trainMlp([[0],[1,2]],[0,1]),/equal length/);
  assert.throws(()=>trainMlp([[0],[1]],[0,0]),/2 classes/);
  assert.throws(()=>trainLinear([1,NaN],[2,3]),/finite/);
  assert.throws(()=>trainLogistic([[0],[Infinity]],[0,1]),/finite/);
  const {X,y}=ruleData();const m=trainDecisionTree(X,y);
  assert.throws(()=>m.predict([NaN,0]),/finite/);
  assert.throws(()=>m.predict([1]),/features/);
});
test("real shop app: auth score order-detained quote db dashboard",async()=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"jer-shop-"));
  const app=createShopApp({secret:"shop-secret",dbFile:path.join(dir,"db.json")});
  assert.equal(app.predictRisk([50,1,8]).label,"approve");
  assert.equal(app.predictRisk([600,6,0]).label,"review");
  assert.equal(app.metrics.cvMeanAccuracy,1);
  const row=app.recordOrder({total:600,items:6,priorOrders:0,customer:"<b>x</b>"});
  assert.equal(row.risk,"review");assert.equal(app.orders().length,1);
  const html=app.renderDashboard("<script>alert(1)</script>");
  assert.ok(!html.includes("<script>")&&html.includes("&lt;script&gt;"));
  assert.ok(!html.includes("<b>x</b>"));
  const port=await app.listen();
  try{
    assert.equal((await fetch(`http://127.0.0.1:${port}/score`,
      {method:"POST",body:"{}"})).status,401);
    const reg=await (await fetch(`http://127.0.0.1:${port}/auth/register`,
      {method:"POST",headers:{"content-type":"application/json"},
       body:JSON.stringify({username:"shariya",password:"password-x"})})).json();
    const auth={authorization:`Bearer ${reg.accessToken}`,
      "content-type":"application/json"};
    const score=await (await fetch(`http://127.0.0.1:${port}/score`,
      {method:"POST",headers:auth,
       body:JSON.stringify({total:600,items:6,priorOrders:0})})).json();
    assert.equal(score.status,"DONE");assert.ok(score.output[0]>=50);assert.ok(score.proof);
    const orderRes=await fetch(`http://127.0.0.1:${port}/order`,
      {method:"POST",headers:auth,body:JSON.stringify({total:600})});
    assert.equal(orderRes.status,422);assert.equal(app.paymentsCalled,0);
    const quote=await (await fetch(`http://127.0.0.1:${port}/quote`,
      {method:"POST",headers:auth,body:JSON.stringify({items:[10,2.5]})})).json();
    assert.deepEqual(quote.output,[12.5]);
  }finally{await app.close();}
});
