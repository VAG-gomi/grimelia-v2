// Real-app composition (ecosystem depth): one shop service wiring account
// sessions + HTTP host under HOLD/proof + file DB/SQL + ML ensemble
// (tree/forest/MLP) + escaped UI rendering. This is composition of the
// existing organs, not a framework. Bounds: single host/process, JSON
// file DB (no transactions), caller supplies TLS key/cert for HTTPS,
// ML trained on the small built-in seed set unless training data given.
import {createHttpHost,createFileDb,createAccountStore,renderUi} from "./host.mjs";
import {trainDecisionTree,trainRandomForest,trainMlp,crossValidate,
  evaluateClassifier} from "./ml.mjs";
import {classifyTool} from "./runtime.mjs";

// Features: [orderTotal, itemCount, priorOrders]. Label: approve/review.
// Seed rule is learnable but not trivially one feature: large first orders
// review, trusted repeat buyers approve.
export function shopTrainingData(){
  const X=[],y=[];
  for(const total of [20,50,80,150,300,600])
    for(const items of [1,3,6])
      for(const prior of [0,2,8]){
        X.push([total,items,prior]);
        y.push(total>=300&&prior<2||total>=600&&prior<8?"review":"approve");
      }
  return {X,y};
}
const HEAD="ASL [creator: shop-app]\nGOAL [serve shop]\nHOLD [delete, spend, send]\n";
export function createShopApp({secret,dbFile,accountFile=null,tls=null,
    training=null,seed=7}={}){
  if(!secret)throw new Error("createShopApp needs secret");
  if(!dbFile)throw new Error("createShopApp needs dbFile");
  const {X,y}=training||shopTrainingData();
  // Training labels are exactly approve/review, both present: alien
  // labels (ok/fraud) previously trained fine and predictRisk then
  // silently approved everything with score 0. Fail closed.
  if(!Array.isArray(y)||!y.length||
     y.some(l=>l!=="approve"&&l!=="review")||
     !y.includes("approve")||!y.includes("review"))
    throw new Error(
      "createShopApp training labels must be approve/review, both present");
  const models={
    tree:trainDecisionTree(X,y),
    forest:trainRandomForest(X,y,{trees:31,seed}),
    mlp:trainMlp(X,y,{hidden:[8],epochs:600,seed}),
  };
  const cv=crossValidate((a,b)=>trainDecisionTree(a,b),X,y,{folds:5,seed});
  const accounts=createAccountStore({secret,file:accountFile});
  const db=createFileDb(dbFile);
  let paymentsCalled=0;
  const tools={pay:classifyTool(async()=>{paymentsCalled++;return "paid";},["spend"])};
  function predictRisk(features){
    if(!Array.isArray(features)||features.length!==3||
       features.some(v=>typeof v!=="number"||!Number.isFinite(v)||v<0))
      throw new Error("predictRisk needs [total, items, priorOrders] finite >=0");
    const votes={approve:0,review:0};
    for(const m of Object.values(models)){
      const p=m.predictProba(features);
      votes.approve+=p.approve||0;votes.review+=p.review||0;
    }
    if(!(votes.approve+votes.review>0))
      throw new Error("predictRisk: models returned no approve/review votes");
    const label=votes.review>votes.approve?"review":"approve";
    return {label,score:Math.round(100*votes.review/3),
      votes:{approve:+(votes.approve/3).toFixed(4),
             review:+(votes.review/3).toFixed(4)},
      models:Object.fromEntries(Object.entries(models)
        .map(([k,m])=>[k,m.predict(features)]))};
  }
  const routes={
    // ML ensemble score, carried by a Jerusalem program under proof.
    "/score":({input})=>{
      const r=predictRisk([input.total,input.items,input.priorOrders]);
      return HEAD+`SET [score = ${r.score}]\nPRINT [score]\n`+
        `VERIFY [score >= 0]\nREPORT [ledger, proof]`;},
    // Payment is a spend-capability tool under HOLD: detained, never runs.
    "/order":({input})=>{
      const total=Number(input.total);
      if(!Number.isFinite(total)||total<=0)throw new Error("order needs total>0");
      return HEAD+`ACT [pay: ${Math.round(total)}]\nVERIFY [true]\nREPORT [ledger, proof]`;},
    "/quote":({input})=>{
      const items=input.items;
      if(!Array.isArray(items)||!items.length||
         items.some(v=>typeof v!=="number"||!Number.isFinite(v)||v<0))
        throw new Error("quote needs items: finite numbers >=0");
      const total=Math.round(items.reduce((a,b)=>a+b,0)*100)/100;
      return HEAD+`SET [total = ${total}]\nPRINT [total]\nVERIFY [total >= 0]\nREPORT [ledger, proof]`;},
  };
  const host=createHttpHost({routes,tools,accounts,authRoutes:true,tls});
  return {
    host,accounts,db,models,predictRisk,
    metrics:{cvMeanAccuracy:cv.meanAccuracy,cvScores:cv.scores,
      train:evaluateClassifier(y,X.map(r=>models.forest.predict(r)))},
    get paymentsCalled(){return paymentsCalled;},
    recordOrder(order){
      if(!order||typeof order!=="object"||!Number.isFinite(order.total))
        throw new Error("recordOrder needs an object with finite total");
      const risk=predictRisk([order.total,order.items??1,order.priorOrders??0]);
      const row={id:db.count("orders")+1,total:order.total,
        items:order.items??1,priorOrders:order.priorOrders??0,
        customer:String(order.customer||"guest"),risk:risk.label,score:risk.score};
      db.insert("orders",row);return row;},
    orders(){return db.query(
      "SELECT id, total, customer, risk, score FROM orders ORDER BY id ASC");},
    renderDashboard(title="Shop"){
      const rows=this.orders();
      return renderUi({tag:"main",attrs:{id:"shop"},children:[
        {tag:"h1",text:title},
        {tag:"p",text:`orders ${rows.length} review ${rows.filter(r=>r.risk==="review").length}`},
        ...rows.map(r=>({tag:"div",attrs:{class:"order"},
          text:`#${r.id} ${r.customer} total ${r.total} ${r.risk} ${r.score}`})),
      ]});},
    listen:(port=0)=>host.listen(port),
    close:()=>host.close(),
  };
}
