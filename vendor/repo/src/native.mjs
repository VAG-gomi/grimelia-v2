// Full native runtime + compiler (v0.48): own executable, no Node.
//
// native/jerusalem.c is a C interpreter mirroring the JS reference
// runtime observable semantics (ASL gate, HOLD detention at the
// capability boundary, programming core, lists/records/modules,
// declaration-only imports, all builtins, REMEMBER/LINK memory,
// hash-chained SHA-256 proof — proof values match the JS runtime
// for the same program, parity-tested).
//
// Two builds:
//   buildNativeRuntime(out)        -> jerusalem-native executable
//                                     (runs .jerusalem files)
//   buildNativeProgram(text, out)  -> standalone binary with the
//                                     program (+ resolved imports)
//                                     embedded; runs with no Node,
//                                     no program file, no std/ tree
//
// Bounds: a C compiler is needed at build time only; arena
// allocation (no GC, freed at exit); ACT tools are the built-in
// classified demo/file tools (host JS tools and JEPA verbs fail
// closed in native); call depth capped at 600.
import {execFile} from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {validate} from "./validator.mjs";
import {parse} from "./parser.mjs";
import {PACKAGE_VERSION} from "./version.mjs";

const ROOT=path.join(path.dirname(fileURLToPath(import.meta.url)),"..");
export const NATIVE_RUNTIME_C=path.join(ROOT,"native","jerusalem.c");
const STD_DIR=path.join(ROOT,"std");

export const NATIVE_RUNTIME={
  source:"native/jerusalem.c",
  route:"native-runtime",
  bound:"own executable, no Node at run time; C compiler needed "+
    "at build time only; arena allocation (no GC); ACT limited "+
    "to built-in classified demo/file tools, JEPA verbs fail "+
    "closed; call depth cap 600; arena memory cap 512MiB; "+
    "strong autonomy/production "+
    "UNKNOWN"};

function checkCc(cc,flags){
  if(typeof cc!=="string"||!/^[A-Za-z0-9_./-]+$/.test(cc))
    throw new TypeError("cc must be a plain compiler name or path");
  if(!Array.isArray(flags)||flags.some(f=>typeof f!=="string"||/\s/.test(f)))
    throw new TypeError("flags must be an array of single-token strings");
}
const exec=(cc,args,timeoutMs)=>new Promise((resolve,reject)=>{
  execFile(cc,args,{timeout:timeoutMs},(error,stdout,stderr)=>{
    if(error){error.message=`${cc} failed: ${stderr||error.message}`;reject(error);}
    else resolve({stdout,stderr});
  });
});
// Same output safety as ecosystem buildNativeFile: parent must
// exist, symlink/directory targets refused, overwrite refused
// without force, unique O_EXCL tmp + rename (a pre-planted
// symlink at a predictable tmp path is never followed).
function checkOutFile(outFile,force){
  if(typeof outFile!=="string"||!outFile)
    throw new TypeError("native build needs outFile");
  const parent=path.dirname(path.resolve(outFile));
  let pst=null;
  try{pst=fs.lstatSync(parent);}
  catch(e){
    if(e.code==="ENOENT")
      throw new Error(`output directory does not exist: ${parent}`);
    if(e.code==="ENOTDIR")
      throw new Error(`output parent is not a directory: ${parent}`);
    throw e;
  }
  if(!pst.isDirectory())
    throw new Error(`output parent is not a directory: ${parent}`);
  let st=null;
  try{st=fs.lstatSync(outFile);}
  catch(e){
    if(e.code==="ENOTDIR")
      throw new Error(`output parent is not a directory: ${parent}`);
    if(e.code!=="ENOENT")throw e;
  }
  if(st&&st.isSymbolicLink())
    throw new Error(`refusing symlink output ${outFile}`);
  if(st&&st.isDirectory())
    throw new Error(`refusing directory output ${outFile}`);
  if(st&&!force)
    throw new Error(`refusing overwrite ${outFile} (force to replace)`);
}
async function compileTo(cSource,outFile,{cc,flags,timeoutMs,includeDir}){
  const tmp=`${outFile}.tmp-${process.pid}-`+
    Math.random().toString(36).slice(2,10);
  const tmpC=`${tmp}.c`;
  const t=process.hrtime.bigint();
  try{
    fs.writeFileSync(tmpC,cSource,{flag:"wx"});
    let flagsUsed=flags,fallback=false;
    const args=[...flags,`-DJERUSALEM_VERSION="${PACKAGE_VERSION}"`,
      ...(includeDir?["-I",includeDir]:[]),tmpC,"-o",tmp,"-lm"];
    try{await exec(cc,args,timeoutMs);}
    catch(e){
      if(!flags.includes("-march=native"))throw e;
      flagsUsed=flags.filter(f=>f!=="-march=native");fallback=true;
      await exec(cc,[...flagsUsed,`-DJERUSALEM_VERSION="${PACKAGE_VERSION}"`,
        ...(includeDir?["-I",includeDir]:[]),tmpC,"-o",tmp,"-lm"],timeoutMs);
    }
    fs.chmodSync(tmp,0o755);
    fs.renameSync(tmp,outFile);
    return {outFile:path.resolve(outFile),
      compileMs:Number(process.hrtime.bigint()-t)/1e6,
      flagsUsed,fallback};
  }catch(e){
    try{fs.rmSync(tmp,{force:true});}catch{}
    throw e;
  }finally{
    try{fs.rmSync(tmpC,{force:true});}catch{}
  }
}
// Build the jerusalem-native runtime executable.
export async function buildNativeRuntime(outFile,
  {force=false,cc="cc",flags=["-O2","-std=c11"],timeoutMs=60000}={}){
  checkCc(cc,flags);
  checkOutFile(outFile,force);
  const cSource=fs.readFileSync(NATIVE_RUNTIME_C,"utf8");
  const r=await compileTo(cSource,outFile,{cc,flags,timeoutMs});
  return {...r,route:"native-runtime",version:PACKAGE_VERSION,
    bound:NATIVE_RUNTIME.bound};
}
// Resolve IMPORTs exactly like the runtime (importDir containment,
// then std/) so a standalone binary embeds its whole program.
// Import errors throw at build time instead of FAIL at run time.
function resolveImports(text,importDir){
  const imports=new Map();
  const expand=(src,seen)=>{
    for(const l of parse(src).lines){
      if(l.head!=="IMPORT")continue;
      const name=l.frame.trim();
      if(!/^[a-z][a-z0-9_-]*$/.test(name))
        throw new Error("IMPORT needs [module-name]");
      if(seen.has(name))throw new Error(`import cycle ${name}`);
      if(imports.has(name)){expand(imports.get(name),new Set([...seen,name]));continue;}
      let file=null;
      if(importDir){
        const candidate=path.join(importDir,`${name}.jerusalem`);
        let exists=false;
        try{fs.lstatSync(candidate);exists=true;}catch{}
        if(exists){
          const real=fs.realpathSync(candidate);
          const root=fs.realpathSync(importDir);
          if(real!==root&&!real.startsWith(root+path.sep))
            throw new Error("import escapes importDir");
          if(!fs.statSync(real).isFile())
            throw new Error(`import not found ${name}`);
          file=real;
        }
      }
      if(!file){
        const stdFile=path.join(STD_DIR,`${name}.jerusalem`);
        if(fs.existsSync(stdFile))file=stdFile;
        else throw new Error(`import not found ${name}`);
      }
      const imported=fs.readFileSync(file,"utf8");
      if(imported.includes("\0"))
        throw new Error(`import ${name} contains NUL byte`);
      // declaration-only law, same as runtime expansion
      let depth=0;
      for(const il of parse(imported).lines){
        if(["ACT","DELEGATE","ASK"].includes(il.head))
          throw new Error(`import ${name} cannot act: ${il.head} detained`);
        if(depth===0&&!["ASL","GOAL","HOLD","SHK","TNQ","JSD","MODULE",
          "FN","IMPORT","END"].includes(il.head))
          throw new Error(`import ${name} is declaration-only: ${il.head} detained`);
        if(["MODULE","FN","WHEN","LOOP"].includes(il.head))depth++;
        if(il.head==="END")depth=Math.max(0,depth-1);
      }
      imports.set(name,imported);
      expand(imported,new Set([...seen,name]));
    }
  };
  expand(text,new Set());
  return imports;
}
const cString=s=>'"'+[...Buffer.from(s,"utf8")]
  .map(b=>b===0x22?'\\"':b===0x5c?"\\\\":
    b>=0x20&&b<0x7f?String.fromCharCode(b):
    "\\"+b.toString(8).padStart(3,"0")).join("")+'"';
// Generated C for a standalone program: embedded source + imports,
// then the runtime itself. Exported for inspection/tests.
export function compileNativeRuntimeSource(text,{importDir=null}={}){
  if(typeof text!=="string"||!text)
    throw new TypeError("program text must be a non-empty string");
  if(text.includes("\0"))
    throw new Error("program text contains NUL byte");
  const v=validate(text);
  if(v.verdict!=="PASS")throw new Error("gate blocked: "+v.reason);
  const imports=resolveImports(text,importDir);
  const names=[...imports.keys()];
  return `/* Jerusalem standalone native program (v${PACKAGE_VERSION}):
 * program + ${names.length} import(s) embedded, runtime below.
 * Runs with no Node, no program file, no std/ tree. */
#include <stddef.h>
#define JERUSALEM_EMBEDDED 1
static const char *EMBEDDED_SOURCE = ${cString(text)};
static const char *EMBEDDED_IMPORT_NAMES[] = {${names.map(cString).join(",")}${names.length?",":""}NULL};
static const char *EMBEDDED_IMPORT_TEXTS[] = {${names.map(n=>cString(imports.get(n))).join(",")}${names.length?",":""}NULL};
#include "jerusalem.c"
`;
}
// Build a standalone native binary for one program (full runtime
// semantics, not the C integer subset of --native).
export async function buildNativeProgram(text,outFile,
  {force=false,importDir=null,cc="cc",flags=["-O2","-std=c11"],
   timeoutMs=60000}={}){
  checkCc(cc,flags);
  checkOutFile(outFile,force);
  const cSource=compileNativeRuntimeSource(text,{importDir});
  const r=await compileTo(cSource,outFile,
    {cc,flags,timeoutMs,includeDir:path.dirname(NATIVE_RUNTIME_C)});
  return {...r,route:"native-standalone",version:PACKAGE_VERSION,
    imports:[...resolveImports(text,importDir).keys()],
    bound:NATIVE_RUNTIME.bound};
}

// Jerusalem-written compiler as a standalone native executable
// (v0.48): embeds selfhost/full.jerusalem; the binary gates and
// import-expands its input file, feeds lines to the Jerusalem
// compiler program running on the native interpreter, and prints
// emitted JavaScript raw to stdout. No Node at run time; a C
// compiler is needed at build time only. ACT in compiled output
// is limited to built-in demo tools; JEPA verbs fail closed.
export function compileNativeCompilerSource(){
  const compiler=fs.readFileSync(
    path.join(ROOT,"selfhost","full.jerusalem"),"utf8");
  if(compiler.includes("\0"))
    throw new Error("compiler source contains NUL byte");
  return `/* Jerusalem native compiler (v${PACKAGE_VERSION}):
 * selfhost/full.jerusalem embedded; compiler decisions are made
 * by the Jerusalem program, C driver only gates/feeds/prints. */
#include <stddef.h>
#define JERUSALEM_COMPILER_EMBEDDED 1
static const char *EMBEDDED_COMPILER_SOURCE = ${cString(compiler)};
#include "jerusalem.c"
`;
}
export async function buildNativeCompiler(outFile,
  {force=false,cc="cc",flags=["-O2","-std=c11"],timeoutMs=60000}={}){
  checkCc(cc,flags);
  checkOutFile(outFile,force);
  const cSource=compileNativeCompilerSource();
  const r=await compileTo(cSource,outFile,
    {cc,flags,timeoutMs,includeDir:path.dirname(NATIVE_RUNTIME_C)});
  return {...r,route:"native-compiler",version:PACKAGE_VERSION,
    bound:"Jerusalem-written compiler embedded, no Node at run "+
      "time; C compiler at build time only; ACT demo tools only, "+
      "JEPA verbs fail closed; autonomy/production UNKNOWN"};
}
