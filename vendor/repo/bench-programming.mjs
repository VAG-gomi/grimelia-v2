import {createRuntime,validate} from "./src/index.mjs";
const prog=body=>`ASL [creator: bench]\nGOAL [compute]\nHOLD [delete, spend, send]\n${body}\nREPORT [ledger, proof]`;
async function timeit(label,fn){
  const t0=performance.now();const out=await fn();const ms=performance.now()-t0;
  console.log(`${label}: ${ms.toFixed(1)}ms result=${out}`);return {ms,out};
}
// loop sum 100k: Jerusalem summary trace vs JS native
const loopProg=prog("SET [total = 0]\nLOOP [i from 1 to 100000]\nSET [total = total + i]\nEND\nPRINT [total]");
const jl=await timeit("jerusalem loop 100k (summary trace)",async()=>
  (await createRuntime({traceMode:"summary"}).run(loopProg)).output[0]);
const js=await timeit("javascript loop 100k",async()=>{
  let total=0;for(let i=1;i<=100000;i++)total+=i;return total;});
console.log(`loop identical: ${jl.out===js.out}, jerusalem/js time ratio: ${(jl.ms/js.ms).toFixed(1)}x`);
// fib 20 recursion
const fibProg=prog("FN [fib n]\nWHEN [n < 2]\nRETURN [n]\nEND\nRETURN [fib(n - 1) + fib(n - 2)]\nEND\nPRINT [fib(20)]");
const jf=await timeit("jerusalem fib(20)",async()=>
  (await createRuntime({traceMode:"summary"}).run(fibProg)).output[0]);
const jsf=await timeit("javascript fib(20)",async()=>{
  const fib=n=>n<2?n:fib(n-1)+fib(n-2);return fib(20);});
console.log(`fib identical: ${jf.out===jsf.out}, ratio: ${(jf.ms/jsf.ms).toFixed(1)}x`);
// validate throughput
const t0=performance.now();
for(let i=0;i<10000;i++)validate(loopProg);
const ms=performance.now()-t0;
console.log(`validate 10000 programs: ${ms.toFixed(1)}ms (${Math.round(10000/(ms/1000))}/s)`);
import {compileToJs} from "./src/index.mjs";
const cl=await timeit("jerusalem codegen loop 100k",async()=>compileToJs(loopProg).run().output[0]);
console.log(`codegen loop identical: ${cl.out===js.out}, vs interpreter speedup: ${(jl.ms/cl.ms).toFixed(1)}x`);
const cf=await timeit("jerusalem codegen fib(20)",async()=>compileToJs(fibProg).run().output[0]);
console.log(`codegen fib identical: ${cf.out===jsf.out}, vs interpreter speedup: ${(jf.ms/cf.ms).toFixed(1)}x`);
