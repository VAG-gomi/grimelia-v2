// Native runtime benchmark (v0.47): startup + interpreter speed,
// native binary vs JS CLI / JS interpreter / JS fast route.
// Medians of fresh processes (startup) and in-process runs
// (interpreter). Compile cost reported, never hidden.
import {execFileSync, spawnSync} from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {buildNativeRuntime, buildNativeProgram} from "./src/native.mjs";
import {createRuntime, demoTools} from "./src/runtime.mjs";
import {runFast, warmFast} from "./src/fast.mjs";

const ROOT=path.dirname(fileURLToPath(import.meta.url));
const median=a=>{const s=[...a].sort((x,y)=>x-y);return s[Math.floor(s.length/2)];};
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"jerusalem-bench-native-"));
const wrap=body=>`ASL [creator: bench]\nGOAL [bench]\nHOLD [delete, spend, send]\n${body}\nREPORT [ledger, proof]\n`;
const LOOP=wrap(`SET [total = 0]\nLOOP [i from 1 to 100000]\nSET [total = total + i]\nEND\nPRINT [total]\nVERIFY [total == 5000050000]`);
const FIB=wrap(`FN [fib n]\nWHEN [n < 2]\nRETURN [n]\nEND\nRETURN [fib(n - 1) + fib(n - 2)]\nEND\nPRINT [fib(20)]\nVERIFY [fib(20) == 6765]`);
const FIRST=fs.readFileSync(path.join(ROOT,"examples/first-user.jerusalem"),"utf8");

function timeSpawn(bin,args,reps=15){
  const times=[];
  let out="";
  for(let i=0;i<reps;i++){
    const t=process.hrtime.bigint();
    const r=spawnSync(bin,args,{encoding:"utf8"});
    times.push(Number(process.hrtime.bigint()-t)/1e6);
    out=r.stdout;
    if(r.status!==0)throw new Error(`${bin} ${args} failed: ${r.stdout}${r.stderr}`);
  }
  return {medianMs:median(times),out};
}
async function timeAsync(fn,reps=7){
  const times=[];let out;
  for(let i=0;i<reps;i++){
    const t=process.hrtime.bigint();
    out=await fn();
    times.push(Number(process.hrtime.bigint()-t)/1e6);
  }
  return {medianMs:median(times),out};
}

const runtimeBin=path.join(tmp,"jerusalem-native");
const build=await buildNativeRuntime(runtimeBin);
const firstFile=path.join(ROOT,"examples/first-user.jerusalem");
const loopFile=path.join(tmp,"loop.jerusalem");
const fibFile=path.join(tmp,"fib.jerusalem");
fs.writeFileSync(loopFile,LOOP);fs.writeFileSync(fibFile,FIB);
const standalone=path.join(tmp,"first-standalone");
const standaloneBuild=await buildNativeProgram(FIRST,standalone);

const startupNative=timeSpawn(runtimeBin,[firstFile]);
const startupStandalone=timeSpawn(standalone,[]);
const startupJs=timeSpawn(process.execPath,
  [path.join(ROOT,"src/cli.mjs"),"--run",firstFile]);
const loopNative=timeSpawn(runtimeBin,[loopFile]);
const fibNative=timeSpawn(runtimeBin,[fibFile]);
const loopJsInterp=await timeAsync(()=>
  createRuntime({tools:demoTools}).run(LOOP));
const fibJsInterp=await timeAsync(()=>
  createRuntime({tools:demoTools}).run(FIB));
warmFast(LOOP);warmFast(FIB);
const loopFast=await timeAsync(async()=>runFast(LOOP),15);
const fibFast=await timeAsync(async()=>runFast(FIB),15);

const report={
  version:"0.50.0",
  compileMs:build.compileMs,standaloneCompileMs:standaloneBuild.compileMs,
  binaryBytes:fs.statSync(runtimeBin).size,
  standaloneBytes:fs.statSync(standalone).size,
  startupFirstUserMs:{native:startupNative.medianMs,
    standalone:startupStandalone.medianMs,jsCli:startupJs.medianMs},
  loop100kMs:{nativeSpawn:loopNative.medianMs,
    jsInterpreter:loopJsInterp.medianMs,jsFastWarm:loopFast.medianMs},
  fib20Ms:{nativeSpawn:fibNative.medianMs,
    jsInterpreter:fibJsInterp.medianMs,jsFastWarm:fibFast.medianMs},
  outputsMatch:startupNative.out===startupJs.out&&
    startupStandalone.out===startupJs.out,
  bound:"native spawn includes process start; JS interpreter/fast "+
    "are in-process (no spawn); compile paid once at build; "+
    "shared-CPU medians, machine-dependent",
};
console.log(JSON.stringify(report,null,2));
fs.rmSync(tmp,{recursive:true,force:true});
