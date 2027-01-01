// Real-app ecosystem example: shop service = accounts + HTTP host under
// HOLD/proof + file DB + ML ensemble (tree/forest/MLP) + escaped UI.
// Bound: single host, JSON DB, seed training data; payment detained.
import fs from "node:fs";import os from "node:os";import path from "node:path";
import {createShopApp} from "../src/index.mjs";
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"jer-shop-"));
const app=createShopApp({secret:"demo-secret",dbFile:path.join(dir,"db.json")});
console.log("cv mean accuracy",app.metrics.cvMeanAccuracy);
console.log("risk small repeat",app.predictRisk([50,1,8]));
console.log("risk big first",app.predictRisk([600,6,0]));
console.log("recorded",app.recordOrder(
  {total:600,items:6,priorOrders:0,customer:"first-buyer"}));
const port=await app.listen();
const reg=await (await fetch(`http://127.0.0.1:${port}/auth/register`,
  {method:"POST",headers:{"content-type":"application/json"},
   body:JSON.stringify({username:"shariya",password:"password-x"})})).json();
const auth={authorization:`Bearer ${reg.accessToken}`,"content-type":"application/json"};
console.log("score",await (await fetch(`http://127.0.0.1:${port}/score`,
  {method:"POST",headers:auth,
   body:JSON.stringify({total:600,items:6,priorOrders:0})})).json());
console.log("order (detained)",await (await fetch(`http://127.0.0.1:${port}/order`,
  {method:"POST",headers:auth,body:JSON.stringify({total:600})})).json(),
  "paymentsCalled",app.paymentsCalled);
console.log("dashboard",app.renderDashboard("Shop"));
await app.close();
