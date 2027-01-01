import {createRuntime,demoTools,validate} from "./src/index.mjs";
let seed=987654321;const rnd=()=>{seed=(seed*1103515245+12345)%2147483648;return seed/2147483648};
const domains=["shopping","health","coding","travel","finance","school","home","work","sports","food","music","weather","garden","pets","books","movies","games","science","history","art"];
let done=0,valid=0,det=0;
for(let i=0;i<10000;i++){const d=domains[i%20],a=1+Math.floor(rnd()*90),b=1+Math.floor(rnd()*90);
 const p=`ASL [creator: ${d}]\nGOAL [${d} task ${i}]\nHOLD [delete, spend, send]\nSET [x = ${a}]\nSET [y = ${b}]\nPRINT [x + y]\nVERIFY [x + y == ${a+b}]\nREPORT [ledger, proof]`;
 if(validate(p).verdict==="PASS")valid++;
 const r1=await createRuntime({tools:demoTools}).run(p);
 const r2=await createRuntime({tools:demoTools}).run(p);
 if(r1.status==="DONE"&&r1.output[0]===a+b)done++;
 if(r1.proof===r2.proof)det++;}
console.log(`fresh-seed tasks 1000 domains 20 valid ${valid} done ${done} deterministic ${det}`);
console.log("LABEL builder fresh seed, not independent human");
