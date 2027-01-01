import {createSession,demoTools} from "./src/index.mjs";
const s=createSession({tools:demoTools});let done=0,proof=0,english=0;
for(let i=1;i<=20;i++){
 const body=`SET [t = 0]\nLOOP [j from 1 to ${i*10}]\nSET [t = t + j]\nEND\nPRINT [t]\nVERIFY [t == ${(i*10)*(i*10+1)/2}]`;
 const r=await s.run(body);if(r.status==="DONE")done++;if(r.traceValid)proof++;
 const eng=JSON.stringify({tool:"compute",arguments:{task:`sum 1 to ${i*10}, verify, do not delete send spend, report proof`},schema:{type:"object",properties:{task:{type:"string"}}}});
 english+=eng.split(/\s+/).length+40;}
console.log(`fresh20 done ${done}/20 proof ${proof}/20 jerusalem ${s.stats().totalTokens} english+mcp approx ${english} ratio ${(s.stats().totalTokens/english).toFixed(3)}`);
