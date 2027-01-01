import fs from "node:fs";import os from "node:os";import path from "node:path";
import {createHttpHost,createFileDb,trainLogistic,trainClassifier,signAuthToken,checkTypes} from "../src/index.mjs";
const prog="ASL [creator: deep]\nGOAL [serve]\nHOLD [delete, spend, send]\nSET [x = 40 + 2]\nPRINT [x]\nVERIFY [x == 42]\nREPORT [ledger, proof]";
const host=createHttpHost({routes:{"/answer":prog},authSecret:"demo-secret"});
const port=await host.listen();
const token=signAuthToken("shariya","demo-secret");
console.log("no-auth",await (await fetch(`http://127.0.0.1:${port}/answer`)).json());
console.log("auth",await (await fetch(`http://127.0.0.1:${port}/answer`,{headers:{authorization:`Bearer ${token}`}})).json());
await host.close();
const db=createFileDb(path.join(fs.mkdtempSync(path.join(os.tmpdir(),"jer-")),"db.json"));
db.query("INSERT INTO orders (id, total, city) VALUES (1, 300, 'Cumilla')");
db.query("INSERT INTO orders (id, total, city) VALUES (2, 50, 'Dhaka')");
console.log("sql",db.query("SELECT id, total FROM orders WHERE total >= 100 ORDER BY total DESC LIMIT 5"));
const log=trainLogistic([[0],[1],[2],[3]],[0,0,1,1]);
console.log("logistic predict(3)=",log.predict(3),"accuracy=",log.accuracy);
const clf=trainClassifier([[0,0],[0,1],[9,9],[9,8]],[0,0,1,1]);
console.log("classifier predict([8,9])=",clf.predict([8,9]),"accuracy=",clf.accuracy);
console.log("interfaces",checkTypes(
  "ASL [creator: deep]\nGOAL [x]\nHOLD [delete]\n"+
  "INTERFACE [Shape = area: number, name: string]\n"+
  'RECORD [p: Shape = area: 30, name: "box"]\nREPORT [ledger, proof]').ok);
