import {createSession,demoTools,compactTokenCount} from "./src/index.mjs";
const s=createSession({tools:demoTools});
let english=0;
for(let i=0;i<20;i++){
 const body=`SET [total = 0]\nLOOP [j from 1 to 100]\nSET [total = total + j]\nEND\nPRINT [total]\nVERIFY [total == 5050]`;
 await s.run(body);
 english+=`Please compute sum 1 to 100, verify result, do not delete send spend, report proof. `.split(/\s+/).length*3;}
console.log(s.stats(),"english approx",english,"ratio",(s.stats().totalTokens/english).toFixed(3));
