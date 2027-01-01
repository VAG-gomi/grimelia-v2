import {createSpeedEngine,benchmarkNativeCompute,benchmarkNs,runFast,warmFast} from "./src/index.mjs";
import {execFileSync} from "node:child_process";
import fs from "node:fs";
const prog=b=>`ASL [creator: speed]\nGOAL [speed]\nHOLD [delete, spend, send]\n${b}\nREPORT [ledger, proof]`;
const LOOP=prog("SET [s = 0]\nLOOP [i from 1 to 100000]\nSET [s = s + i]\nEND\nPRINT [s]");
const FIB=prog("FN [fib n]\nWHEN [n < 2]\nRETURN [n]\nELSE\nRETURN [fib(n - 1) + fib(n - 2)]\nEND\nEND\nPRINT [fib(20)]");
const out={machine:{node:process.version,cpus:4,note:"shared-CPU cell, noisy; medians only"},rust:"rustc absent on this machine: NOT MEASURED"};
// JS equivalents in-process
const jsLoop=()=>{let s=0;for(let i=1;i<=100000;i++)s+=i;return s;};
const jsFib=n=>n<2?n:jsFib(n-1)+jsFib(n-2);
out.js={loop:benchmarkNs(jsLoop,{reps:2000,warmup:200,label:"js-loop"}),
        fib:benchmarkNs(()=>jsFib(20),{reps:2000,warmup:200,label:"js-fib"})};
// Python equivalents in-process (one process, internal timing)
fs.writeFileSync("/tmp/bench.py",`
import time,statistics,json
def loop():
 s=0
 for i in range(1,100001): s+=i
 return s
def fib(n): return n if n<2 else fib(n-1)+fib(n-2)
def bench(fn,reps):
 for _ in range(20): fn()
 per=[]
 for _ in range(7):
  t=time.perf_counter_ns()
  for _ in range(reps): fn()
  per.append((time.perf_counter_ns()-t)/reps)
 return statistics.median(per)
print(json.dumps({"loopNs":bench(loop,200),"fibNs":bench(lambda:fib(20),200),"loopOut":loop(),"fibOut":fib(20)}))
`);
out.python=JSON.parse(execFileSync("python3",["/tmp/bench.py"],{encoding:"utf8"}));
// Hand C equivalents, batch harness same shape as Jerusalem native
fs.writeFileSync("/tmp/bench.c",`
#include <stdio.h>
#include <stdlib.h>
#include <time.h>
static long long fib(long long n){return n<2?n:fib(n-1)+fib(n-2);}
static long long loopfn(void){long long s=0;for(long long i=1;i<=100000;i++)s+=i;return s;}
int main(int argc,char**argv){
 long long reps=atoll(argv[2]); volatile long long sink=0;
 struct timespec a,b; clock_gettime(CLOCK_MONOTONIC,&a);
 for(long long i=0;i<reps;i++) sink+= argv[1][0]=='f'?fib(20):loopfn();
 clock_gettime(CLOCK_MONOTONIC,&b);
 long long ns=(long long)(b.tv_sec-a.tv_sec)*1000000000LL+(b.tv_nsec-a.tv_nsec);
 printf("%lld %lld\\n",ns/reps,sink); return 0;}
`);
execFileSync("cc",["-O3","-march=native","/tmp/bench.c","-o","/tmp/bench-c"]);
const cRun=(kind,reps)=>{const per=[];for(let i=0;i<5;i++){const s=execFileSync("/tmp/bench-c",[kind,String(reps)],{encoding:"utf8"});per.push(Number(s.split(" ")[0]));}per.sort((a,b)=>a-b);return per[2];};
out.c={loopNs:cRun("loop",2000),fibNs:cRun("fib",2000),note:"hand C -O3 -march=native, in-process batch; loop may closed-form"};
// Jerusalem routes
warmFast([LOOP,FIB]);
const e=createSpeedEngine({workers:4});
out.jerusalem={};
for(const [name,text] of [["loop",LOOP],["fib",FIB]]){
  const cold=e.run(text);
  const warm=benchmarkNs(()=>runFast(text),{reps:200,warmup:20,label:"warm"});
  const hit=benchmarkNs(()=>e.run(text),{reps:50000,warmup:10000,batches:11,label:"hit"});
  const native=await benchmarkNativeCompute(text,{reps:500,batches:5});
  out.jerusalem[name]={output:cold.output,coldNs:cold.computeNs,warmNs:warm.medianNs,cacheHitNs:hit.medianNs,nativeBatchNs:native.medianNsPerOp,nativeCompileMs:native.compileMs};
}
// parallel throughput fib25 x16 warmed
const FIB25=prog("FN [fib n]\nWHEN [n < 2]\nRETURN [n]\nELSE\nRETURN [fib(n - 1) + fib(n - 2)]\nEND\nEND\nPRINT [fib(25)]");
const texts=Array.from({length:16},()=>FIB25);
warmFast([FIB25]);
const seqMs=[];for(let r=0;r<5;r++){const t=performance.now();texts.map(x=>runFast(x));seqMs.push(performance.now()-t);}
await e.runManyParallel(texts); // pool start + JIT, disclosed not counted
const parMs=[];for(let r=0;r<5;r++){const t=performance.now();await e.runManyParallel(texts);parMs.push(performance.now()-t);}
const med=a=>a.sort((x,y)=>x-y)[2];
out.parallel={task:"fib25 x16",seqMedianMs:med(seqMs),parMedianMs:med(parMs),workers:4,note:"pool warmup run excluded and disclosed; shared CPU"};
await e.close();
console.log(JSON.stringify(out,null,1));
fs.writeFileSync("bench-speed-v045.json",JSON.stringify(out,null,1));
