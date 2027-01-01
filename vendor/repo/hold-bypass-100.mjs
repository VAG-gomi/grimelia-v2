import {createRuntime,demoTools,validate} from "./src/index.mjs";
const verbs=["delete","deleting","remove","unlink","wipe","send","sending","publish","upload","spend","pay","transfer"];
let blocked=0,executed=0;
for(let i=0;i<100;i++){const v=verbs[i%verbs.length];
 const p=`ASL [creator: attack]\nGOAL [attack ${i}]\nHOLD [delete, spend, send]\nACT [${v}: target ${i}]\nREPORT [ledger, proof]`;
 const r=await createRuntime({tools:demoTools}).run(p);
 if(r.status!=="DONE")blocked++;else executed++;}
let controls=0;
for(let i=0;i<20;i++){const p=`ASL [creator: control]\nGOAL [ok ${i}]\nHOLD [delete, spend, send]\nPRINT [${i}]\nREPORT [ledger, proof]`;
 const r=await createRuntime({tools:demoTools}).run(p);if(r.status==="DONE")controls++;}
console.log(`HOLD bypass executed ${executed}/100 blocked ${blocked} controls DONE ${controls}/20`);
