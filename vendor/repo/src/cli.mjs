#!/usr/bin/env node
import {readFileSync,existsSync} from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
// Direct module imports, not index.mjs: cold CLI must not parse
// investigator/host/ml/app/selfhost to run one program.
import {validate} from "./validator.mjs";
import {narrate} from "./narrator.mjs";
import {createRuntime,demoTools} from "./runtime.mjs";
const USAGE="jerusalem [--run] <program-file> [--import-dir <dir>]\n"+
  "init: jerusalem init <dir> [--name <name>]\n"+
  "native: jerusalem --native <program-file> -o <binary> [--force]\n"+
  "native full runtime: jerusalem --native-full <program-file> -o <binary> [--force] [--import-dir <dir>]\n"+
  "build runtime: jerusalem --build-runtime -o <binary> [--force]\n"+
  "build compiler: jerusalem --build-compiler -o <binary> [--force]\n"+
  "learn: jerusalem --tutorials | --examples\n"+
  "tools: format lint debug lsp completions explain (library API)\n"+
  "doctor: jerusalem --doctor <program-file>\n"+
  "council: jerusalem --council [budget] [seed]\n"+
  "example: jerusalem --run examples/first-user.jerusalem";
const args=process.argv.slice(2);
const usageError=message=>{
  console.error(`error: ${message}\nusage: ${USAGE}`);process.exit(2);};
if(args[0]==="--help"||args[0]==="-h"||!args[0]){
  if(args.length>1)usageError("unexpected extra arguments");
  console.log(USAGE);process.exit(0);}
// Ecosystem commands (lazy imports keep cold --run light).
if(args[0]==="init"){
  const dir=args[1];
  if(!dir)usageError("missing directory after init");
  let name;
  const rest=args.slice(2);
  if(rest.length){
    if(rest[0]!=="--name"||!rest[1]||rest.length>2)
      usageError("unexpected extra arguments");
    name=rest[1];
  }
  try{
    const {initProject}=await import("./ecosystem.mjs");
    const r=initProject(dir,{name});
    console.log("INIT:",r.dir);
    for(const f of r.files)console.log(" ",f);
    console.log("NEXT:",r.next);
  }catch(e){console.error(`error: ${e.message}`);process.exit(2);}
  process.exit(0);
}
if(args[0]==="--council"){
  const budget=args[1]===undefined?170:Number(args[1]);
  const seed=args[2]===undefined?1:Number(args[2]);
  if(args.length>3||!Number.isInteger(budget)||budget<10||!Number.isFinite(seed))
    usageError("usage: jerusalem --council [budget>=10] [seed]");
  const {councilHunt}=await import("./council.mjs");
  let r;
  try{r=await councilHunt({budget,seed,rounds:17,useNative:false});}
  catch(e){console.error(`error: ${e.message}`);process.exit(2);}
  console.log("COUNCIL:",r.headline??"no claims","verdict",r.verdict,"ownerEye",r.ownerEye);
  if(r.controls)console.log("CONTROLS: bad",r.controls.badCaught+"/"+r.controls.badTotal,
    "good",r.controls.goodCleared+"/"+r.controls.goodTotal);
  if(r.resolution)console.log("RESOLUTION:",r.resolution.mode,"attempts",r.resolution.attempts.length,
    "experiments",r.resolution.totalExperiments,"resolved",r.resolution.resolved);
  if(r.funnel)console.log("FUNNEL:",JSON.stringify(r.funnel));
  for(const u of r.resolution?.remainingUnknowns??[])
    console.log("UNKNOWN:",u.classification,u.action);
  console.log("BOUND:",r.autonomyBound);
  console.log("EVIDENCE:",r.evidenceHash);
  // Exit 0 means the hunt completed; the verdict line is the result
  // (UNKNOWN is a completed hunt, not a crash). Usage errors exit 2.
  process.exit(0);
}
if(args[0]==="--tutorials"||args[0]==="--examples"){
  if(args.length>1)usageError("unexpected extra arguments");
  const {readdirSync}=await import("node:fs");
  const root=path.join(path.dirname(fileURLToPath(import.meta.url)),"..");
  const rel=args[0]==="--tutorials"?"tutorials":"examples/cookbook";
  try{
    for(const f of readdirSync(path.join(root,rel)).sort())
      console.log(path.join(root,rel,f));
  }catch{console.error(`error: ${rel} not shipped here`);process.exit(2);}
  process.exit(0);
}
if(args[0]==="--build-runtime"||args[0]==="--build-compiler"){
  let out=null,force=false;
  const rest=args.slice(1);
  for(let i=0;i<rest.length;i++){
    if(rest[i]==="-o"&&rest[i+1]&&!rest[i+1].startsWith("-")&&!out)out=rest[++i];
    else if(rest[i]==="--force")force=true;
    else usageError("unexpected extra arguments");
  }
  if(!out)usageError(`missing -o <binary> after ${args[0]}`);
  try{
    const native=await import("./native.mjs");
    const build=args[0]==="--build-compiler"
      ?native.buildNativeCompiler:native.buildNativeRuntime;
    const r=await build(out,{force});
    console.log(args[0]==="--build-compiler"
      ?"NATIVE_COMPILER:":"NATIVE_RUNTIME:",r.outFile);
    console.log("COMPILE_MS:",r.compileMs.toFixed(1),
      "FLAGS:",r.flagsUsed.join(" "));
  }catch(e){console.error(`error: ${e.message}`);process.exit(1);}
  process.exit(0);
}
const runMode=args[0]==="--run",doctorMode=args[0]==="--doctor",
  nativeMode=args[0]==="--native",nativeFullMode=args[0]==="--native-full";
if(args[0].startsWith("-")&&!runMode&&!doctorMode&&!nativeMode&&!nativeFullMode)
  usageError(`unknown option ${args[0]}`);
const file=(runMode||doctorMode||nativeMode||nativeFullMode)?args[1]:args[0];
if(!file)usageError(`missing program file after ${args[0]}`);
// Optional --import-dir <dir> after the program file (--run only).
let importDirFlag=null,nativeOut=null,nativeForce=false;
const rest=args.slice((runMode||doctorMode||nativeMode||nativeFullMode)?2:1);
if(nativeMode||nativeFullMode){
  for(let i=0;i<rest.length;i++){
    if(rest[i]==="-o"&&rest[i+1]&&!rest[i+1].startsWith("-")&&!nativeOut)nativeOut=rest[++i];
    else if(rest[i]==="--force")nativeForce=true;
    else if(nativeFullMode&&rest[i]==="--import-dir"&&rest[i+1]&&!importDirFlag)importDirFlag=rest[++i];
    else usageError("unexpected extra arguments");
  }
  if(!nativeOut)usageError(`missing -o <binary> after ${args[0]} <file>`);
}else if(rest.length){
  if(!runMode||rest[0]!=="--import-dir"||!rest[1]||rest.length>2)
    usageError("unexpected extra arguments");
  importDirFlag=rest[1];
}
let text;
try{text=readFileSync(file,"utf8");}
catch(e){console.error(`error: cannot read ${file}: ${e.code||e.message}`);
  process.exit(2);}
if(nativeFullMode){
  try{
    const {buildNativeProgram}=await import("./native.mjs");
    const r=await buildNativeProgram(text,nativeOut,
      {force:nativeForce,importDir:importDirFlag});
    console.log("NATIVE_FULL:",r.outFile);
    console.log("COMPILE_MS:",r.compileMs.toFixed(1),
      "FLAGS:",r.flagsUsed.join(" "),
      "IMPORTS:",r.imports.join(",")||"none");
  }catch(e){console.error(`error: ${e.message}`);process.exit(1);}
  process.exit(0);
}
if(nativeMode){
  try{
    const {buildNativeFile}=await import("./ecosystem.mjs");
    const r=await buildNativeFile(text,nativeOut,{force:nativeForce});
    console.log("NATIVE:",r.outFile);
    console.log("COMPILE_MS:",r.compileMs.toFixed(1),
      "FLAGS:",r.flagsUsed.join(" "));
  }catch(e){console.error(`error: ${e.message}`);process.exit(1);}
  process.exit(0);
}
if(doctorMode){
  const {doctor}=await import("./doctor.mjs");
  const d=await doctor(text);
  console.log(JSON.stringify(d));
  // Doctor gates like validate/--run: exit 0 only when every check
  // passes, so CI/scripts can rely on the exit code.
  const checks=["format","lint","debug","lsp","completions","explain"];
  process.exit(checks.every(k=>d[k]===true)?0:1);
}
if(!runMode){
  const v=validate(text);
  if(v.verdict!=="PASS"){console.log("REPAIR:",v.reason);process.exit(1);}
  console.log("PASS");console.log(narrate(v.ast));
}else{
  // Import resolution: an explicit --import-dir wins. Otherwise the
  // first candidate directory that actually holds the program's
  // non-std imports: <program-dir>/lib (the shipped examples layout,
  // examples/lib/mathlib.jerusalem), <program-dir>, then packages/
  // (installed packages). Std imports always resolve from std/.
  const stdDir=path.join(path.dirname(fileURLToPath(import.meta.url)),"..","std");
  const imports=[...text.matchAll(/^[ \t]*IMPORT(?:\s+[!?>~&])?(?:\s+@[NKSJ])?\s*\[([a-z][a-z0-9_-]*)\]/gm)]
    .map(m=>m[1])
    .filter(name=>!existsSync(path.join(stdDir,`${name}.jerusalem`)));
  const programDir=path.dirname(path.resolve(file));
  const candidates=[path.join(programDir,"lib"),programDir,
    path.resolve("packages")];
  const importDir=importDirFlag||
    candidates.find(dir=>imports.length&&
      imports.every(name=>existsSync(path.join(dir,`${name}.jerusalem`))))||
    "packages";
  const r=await createRuntime({tools:demoTools,importDir}).run(text);
  console.log("STATUS:",r.status);
  for(const o of r.output||[])console.log("PRINT:",o);
  for(const x of r.results)console.log(`${x.tool}(${x.args.join(", ")}) = ${x.result}`);
  console.log("MEMORY:",JSON.stringify(r.memory));
  console.log("PROOF:",r.proof,"traceValid:",r.traceValid);
  if(r.reason)console.log("REASON:",r.reason);
  process.exit(r.status==="DONE"?0:1);
}
