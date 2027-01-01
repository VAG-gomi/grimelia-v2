import {createRuntime,demoTools,compileToJs} from "./src/index.mjs";
const prog=`ASL [creator: bench]\nGOAL [loop]\nHOLD [delete]\nSET [t = 0]\nLOOP [i from 1 to 100000]\nSET [t = t + i]\nEND\nPRINT [t]\nREPORT [ledger, proof]`;
const median=a=>a.sort((x,y)=>x-y)[Math.floor(a.length/2)];
async function run(kind){const samples=[];
 for(let r=0;r<3;r++)kind==="interp"?await createRuntime({tools:demoTools}).run(prog):compileToJs(prog).run();
 for(let r=0;r<31;r++){const t0=performance.now();
  const out=kind==="interp"?(await createRuntime({tools:demoTools}).run(prog)).output:compileToJs(prog).run().output;
  samples.push(performance.now()-t0);if(out[0]!==5000050000)throw new Error("wrong");}
 return {median:median(samples),min:Math.min(...samples),max:Math.max(...samples)};}
for(const k of ["interp","codegen"]){const r=await run(k);
 console.log(k,`median ${r.median.toFixed(2)}ms min ${r.min.toFixed(2)} max ${r.max.toFixed(2)} reps31 warmup3`);}
