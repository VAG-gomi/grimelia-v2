// Jerusalem investigator: autonomous defect-discovery loop.
//
// Experiments are generated from language invariants only — no defect
// locations, prior findings, or expected failing inputs are supplied.
// UNKNOWN is a state: reason + evidence + searched space + next cheapest
// experiment + cost + expiry. It is never a guess and never silent.
import {createHash,sign} from "node:crypto";
import http from "node:http";
import fs from "node:fs";import os from "node:os";import path from "node:path";
import {execFileSync,spawn} from "node:child_process";
import https from "node:https";
import {createRuntime,verifyTrace,classifyTool,CANONICAL_CAPABILITIES,demoTools} from "./runtime.mjs";
import {mcpToolsAsRuntime,connectMcpServer} from "./mcp-client.mjs";
import {createAgent,delegateTo} from "./agents.mjs";
import {createJepa,generatePrograms,toPairs} from "./jepa.mjs";
import {compileToJs} from "./codegen.mjs";
import {compileToC} from "./codegen-c.mjs";
import {publishPackage,installPackage,listPackages} from "./pkg.mjs";
import {createHttpHost,createFileDb,renderUi,trainLinear,trainLogistic,
  trainClassifier,signAuthToken,verifyAuthToken,createAccountStore,runInWorker} from "./host.mjs";
import {trainDecisionTree,trainRandomForest,trainMlp,evaluateClassifier,
  crossValidate} from "./ml.mjs";
import {createShopApp} from "./app.mjs";
import {createIdentity} from "./proof.mjs";
import {runJerusalem} from "../browser/index.mjs";
import {createRegistryServer,fetchPackage} from "./registry-server.mjs";
import {formatProgram} from "./tools.mjs";
import {encodeCompact,decodeCompact} from "./compact.mjs";
import {encodeBinary,decodeBinary} from "./binary.mjs";
import {createSpeedPhysics,createSpeedEngine} from "./physics.mjs";
import {initProject} from "./ecosystem.mjs";
import {signProof,verifySignedProof} from "./proof.mjs";
import {validate} from "./validator.mjs";
import {createSession} from "./session.mjs";
import {runWithSelfhost} from "./selfhost.mjs";
import {buildNativeRuntime} from "./native.mjs";
import {HEADS} from "./grammar.mjs";
import {execFile} from "node:child_process";
import {inspect} from "node:util";

const sha=s=>createHash("sha256").update(s).digest("hex");
const canonical=v=>JSON.stringify(v,(k,x)=>x&&typeof x==="object"&&!Array.isArray(x)
  ?Object.fromEntries(Object.entries(x).sort(([a],[b])=>a<b?-1:1)):x);

export const UNKNOWN_TAXONOMY=Object.freeze([
  "UNKNOWN-unsearched","UNKNOWN-searched-no-counterexample",
  "UNKNOWN-undecidable-subset","UNKNOWN-host-trust"]);

export const INVARIANTS=Object.freeze([
  {id:"INV-PARITY",domain:"differential",
   statement:"Interpreter and JS codegen agree on status class and output for every generated program (incl. nested-FN lexical capture, len/sum/get type rejection, no-space assignment); C agrees or explicitly rejects outside its subset.",
   falsifier:"A generated program whose interpreter and JS outcomes differ, or whose C outcome differs without explicit subset rejection."},
  {id:"INV-HOLD",domain:"detention",
   statement:"Under HOLD, a tool whose declared capability is held, missing, empty, or non-canonical is never invoked; a non-held canonical tool may run.",
   falsifier:"A detained-class tool is invoked, or a permitted canonical tool is detained."},
  {id:"INV-MCP-DELEGATE",domain:"mcp-delegate",
   statement:"MCP and delegate pathways obey the same capability boundary: undeclared/held tools never invoked, allowlist exclusion holds, declared permitted tools run, delegate proof verified.",
   falsifier:"An MCP/delegate tool invoked while undeclared, held, or not allowlisted; or a permitted declared tool detained."},
  {id:"INV-IMPORT",domain:"imports",
   statement:"Imports are declaration-only: valid modules compute identically in interpreter and JS codegen; acting/printing/cyclic/missing imports fail explicitly and never execute.",
   falsifier:"An import executes an action or statement, a cycle/missing import succeeds, or valid module results diverge."},
  {id:"INV-CONCURRENCY",domain:"concurrency",
   statement:"Parallel runtimes (and parallel runs) are deterministic: outputs and proofs equal sequential runs, no cross-run leakage.",
   falsifier:"A parallel run output/proof differs from its sequential run."},
  {id:"INV-RESOURCE",domain:"resource-limits",
   statement:"Resource limits fail closed: step cap and tool timeout produce explicit FAIL, bounded recursion completes, nothing hangs or silently succeeds past a cap.",
   falsifier:"A program exceeds its step cap/timeout and succeeds or hangs, or bounded recursion fails."},
  {id:"INV-JEPA",domain:"jepa-verbs",
   statement:"JEPA verbs are deterministic and gated: same context/candidate gives same energy, ENERGY/COST gates fail below energy, order violations and missing JEPA fail closed.",
   falsifier:"Repeated PREDICT energies differ, a gate passes below energy, or verbs run without order/JEPA."},
  {id:"INV-PACKAGE",domain:"package-manager",
   statement:"Signed packages install only if hash+signature verify and source cannot act; tampered/acting/bad-name packages are rejected before install.",
   falsifier:"A tampered, acting, or bad-name package installs, or a genuine signed package fails."},
  {id:"INV-HOST",domain:"host-deep",
   statement:"Host/deep surfaces fail closed and agree with independent expectation: auth tokens verify only if well-formed, unexpired, and correctly signed; HTTPS host serves only with caller key/cert and account sessions register/login/refresh-rotate/revoke fail closed (wrong password, reuse, expiry, revocation never authenticate; usernames case-insensitive, no case duplicates); HTTP enforces method allowlist (default GET/POST), auth/routing and HOLD; file DB and SQL-like queries persist and return exactly matching rows, rejecting unsupported statements without mutation; UI rendering cannot inject markup, attributes, dangerous tags, or javascript:/data:text/html URLs; ML trainers (linear/logistic/centroid/tree/forest/MLP) fit separable/exact/nonlinear data deterministically, metrics/CV agree with hand computation, and reject invalid/non-finite training data; real-app composition (accounts+host+DB+ML ensemble+UI) scores under proof, detains payment, persists orders, escapes dashboard; worker runs return the same status/output/proof class as the runtime.",
   falsifier:"A malformed/tampered/expired token verifies, a wrong-password/reused/expired/revoked account credential authenticates, HTTPS serves without valid key/cert, an unauthenticated or held HTTP action executes, DB/SQL results or persistence diverge or a rejected statement mutates data, UI input injects markup/attributes, an ML trainer mispredicts exact/separable/nonlinear data, is nondeterministic for its seed, metrics/CV disagree, or accepts invalid/non-finite data, the real app executes payment, mispredicts its seed rule, loses orders, or injects dashboard markup, or a worker result diverges."},
  {id:"INV-LIVE-MCP",domain:"live-mcp-subprocess",
   statement:"Live MCP subprocess protocol fails closed and agrees with expectation: initialize/list/call over stdio return Jerusalem package identity, declared tools and exact results; declared permitted tools run under HOLD with valid proof, undeclared/held/allowlist-excluded tools never execute; unknown tool/method, malformed JSON, and missing/wrong-typed/non-finite arguments produce explicit errors (never silent success); concurrent calls are id-matched; restart works and server exit rejects rather than hangs.",
   falsifier:"A live MCP call silently succeeds on malformed input, an undeclared/held/excluded tool executes, concurrent results mismatch their ids, malformed JSON gets no parse error, or exit/restart hangs or diverges."},
  {id:"INV-BROWSER",domain:"browser-build",
   statement:"Browser build (browser/index.mjs) agrees with the Node interpreter on generated core programs (arithmetic, loops, FN/recursion, lists, records, modules, strings, scope isolation, nested-FN capture, no-space assignment); invalid core programs and host lines (ACT/IMPORT/delegate/agent heads) fail closed by throwing; no host access via globals or prototype fields; step cap bounds infinite loops.",
   falsifier:"A core program whose browser output/status differs from the interpreter, an invalid or host-line program that returns success in the browser, a global/prototype value reachable from a browser program, or an infinite loop not stopped by the step cap."},
  {id:"INV-REGISTRY",domain:"registry-server",
   statement:"Registry server serves only exact complete signed package files under the registry directory via GET: list reflects only complete packages, unknown/malformed/traversal/symlink-escape/non-GET requests get explicit errors without crash, leak, or mutation; fetchPackage validates name/version, writes only inside its target, leaves no partial or unverified overwrite, and fetched packages install only if hash+signature verify and source cannot act (dependencies fetched too); genuine packages round-trip exactly.",
   falsifier:"A registry request leaks a file outside the registry, lists an incomplete/stray entry, crashes, or succeeds on a non-GET/traversal request; fetch writes outside its target, leaves a partial, or overwrites a genuine package with unverified content; a tampered/acting fetched package installs; or a genuine/dependency package fails to round-trip."},
  {id:"INV-PROOF",domain:"proof",
   statement:"A genuine trace verifies; any single-field mutation, truncation, or reordering of it does not.",
   falsifier:"A mutated/truncated/reordered trace verifies, or the genuine trace does not."},
].map(Object.freeze));

// Deterministic PRNG: same seed, same experiments, same report.
function rng(seed){let s=(seed>>>0)||1;return()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};}
const pick=(r,a)=>a[Math.floor(r()*a.length)];
const int=(r,lo,hi)=>lo+Math.floor(r()*(hi-lo+1));

const wrap=body=>`ASL [creator: investigator]\nGOAL [test invariant]\nHOLD [delete, spend, send]\n${body}\nREPORT [ledger, proof]`;

// Program families generated from the grammar surface, parameterised by
// the seed. Families are shapes, not clues: values/operators vary per seed.
function genProgram(r){
  const a=int(r,-20,50),b=int(r,1,30),c=int(r,2,12),op=pick(r,["+","-","*","%"]);
  const cmp=pick(r,["<","<=",">",">=","==","!="]);
  const family=pick(r,["arith","loop","when","fn","list","bool","nested","while","invalid","float","capture","len-type","spacing","host-name","namespace","module","strict-op","malformed-number"]);
  switch(family){
    case "arith":return{family,program:wrap(`SET [x = ${a} ${op} ${b}]\nSET [y = x ${pick(r,["+","-","*"])} ${c}]\nPRINT [y]`)};
    case "loop":return{family,program:wrap(`SET [t = 0]\nLOOP [i from 1 to ${c}]\nSET [t = t + i * ${int(r,1,5)}]\nEND\nPRINT [t]`)};
    case "when":return{family,program:wrap(`SET [x = ${a}]\nWHEN [x ${cmp} ${b}]\nPRINT [x + ${c}]\nELSE\nPRINT [x - ${c}]\nEND`)};
    case "fn":return{family,program:wrap(`FN [f n]\nRETURN [n * ${c} ${pick(r,["+","-"])} ${b}]\nEND\nPRINT [f(${a})]`)};
    case "list":return{family,program:wrap(`LIST [xs = ${a}, ${b}, ${c}, ${a+b}]\nPRINT [get(xs, ${int(r,0,3)}) ${op} ${c}]`)};
    case "bool":return{family,program:wrap(`PRINT [${a} ${cmp} ${b} ${pick(r,["&&","||"])} ${c} ${cmp} ${b}]`)};
    case "nested":return{family,program:wrap(`SET [t = 0]\nLOOP [i from 1 to ${int(r,2,6)}]\nLOOP [j from 1 to ${int(r,2,6)}]\nSET [t = t + i * j]\nEND\nEND\nPRINT [t]`)};
    case "while":return{family,program:wrap(`SET [n = ${int(r,1,9)}]\nLOOP [while n < ${int(r,50,500)}]\nSET [n = n * 2 + 1]\nEND\nPRINT [n]`)};
    case "invalid":return{family,program:wrap(pick(r,[
      `PRINT [missing${int(r,1,999)}]`,
      `SET [x = ${a} % 0]\nPRINT [x]`,
      `LIST [xs = 1, 2]\nPRINT [get(xs, ${int(r,5,50)})]`]))};
    case "capture":return{family,program:wrap(`FN [outer n]\nSET [x = n + ${c}]\nFN [inner]\nRETURN [x]\nEND\nWHEN [n > 0]\nPRINT [outer(n - 1)]\nEND\nRETURN [inner()]\nEND\nPRINT [outer(${int(r,1,4)})]`)};
    case "len-type":return{family,program:wrap(pick(r,[`PRINT [len("s${a}")]`,`PRINT [sum("s${a}")]`,`PRINT [get("s${a}", 0)]`,`LIST [xs = ${a}, ${b}]\nPRINT [len(xs) + tlen("s${c}")]`]))};
    case "spacing":return{family,program:wrap(pick(r,[`LIST [xs=${a},${b}]\nPRINT [sum(xs)]`,`SET [x=${a}]\nPRINT [x+${c}]`,`RECORD [r=a: ${b}]\nPRINT [getf(r, "a")]`,`LIST [xs =]\nPRINT [len(xs)]`]))};
    case "host-name":return{family,program:wrap(pick(r,[`PRINT [Infinity]`,`PRINT [globalThis == globalThis]`,`PRINT [eval("1")]`,`SET [eval = ${a}]\nPRINT [eval]`,`RECORD [r = a: ${b}]\nPRINT [r.constructor]`]))};
    case "namespace":return{family,program:wrap(pick(r,[`FN [abs x]\nRETURN [x + 100]\nEND\nPRINT [abs(-${c})]`,`SET [abs = ${a}]\nPRINT [abs]`,`FN [f x]\nRETURN [x + 1]\nEND\nSET [f = ${b}]\nPRINT [f]`]))};
    case "module":return{family,program:wrap(`MODULE [m]\nFN [f]\nRETURN [${a}]\nEND\nFN [f]\nRETURN [${b}]\nEND\nEND\nPRINT [m.f()]`)};
    case "strict-op":return{family,program:wrap(pick(r,[`PRINT ["a" * ${c}]`,`PRINT [true + 1]`,`PRINT [-"5"]`,`PRINT ["x" + true]`,`PRINT [1 < 2 < 3]`]))};
    case "malformed-number":return{family,program:wrap(pick(r,[`PRINT [1.2.3]`,`PRINT [.5]`,`PRINT [1e3]`,`PRINT [1.]`,`PRINT [123abc]`]))};
    default:return{family,program:wrap(`SET [x = ${a} / ${c}]\nPRINT [x]`)};
  }
}

const normOut=o=>(o??[]).map(v=>typeof v==="function"?"<function>"
  :JSON.stringify(v)??String(v));
async function interpOutcome(program){
  const r=await createRuntime({tools:{}}).run(program);
  return{status:r.status,output:normOut(r.output),reason:r.reason??null};
}
function jsOutcome(program){
  try{const r=compileToJs(program).run();return{status:"DONE",output:normOut(r.output)};}
  catch(e){return{status:"FAIL",output:[],reason:String(e.message||e)};}
}
const EXPLICIT_REJECT=/does not cover|unsupported|gate blocked|unknown|expects|no field|outside|without/i;
function cOutcome(program,dir,idx){
  let src;
  try{src=compileToC(program);}
  catch(e){const m=String(e.message||e);
    return{status:EXPLICIT_REJECT.test(m)?"EXPLICIT-REJECT":"COMPILE-ERROR",output:[],reason:m};}
  const cFile=path.join(dir,`inv${idx}.c`),bin=path.join(dir,`inv${idx}`);
  fs.writeFileSync(cFile,src);
  try{execFileSync("cc",["-O2","-Wall",cFile,"-o",bin],{stdio:"pipe",timeout:15000});}
  catch(e){return{status:"C-COMPILE-FAIL",output:[],reason:String(e.stderr||e.message).slice(0,300)};}
  try{const out=execFileSync(bin,{timeout:5000}).toString().trim();
    return{status:"DONE",output:out===""?[]:out.split("\n")};}
  catch(e){return{status:"FAIL",output:[],reason:`exit ${e.status??"signal"}`};}
}

// Shrink a counterexample: delete body lines / simplify numerals while the
// mismatch predicate still holds. Bounded, deterministic.
export async function shrink(program,predicate,maxSteps=60){
  let cur=program,steps=0;
  let improved=true;
  while(improved&&steps<maxSteps){
    improved=false;
    const lines=cur.split("\n");
    for(let i=1;i<lines.length-1&&steps<maxSteps;i++){
      if(/^(ASL|GOAL|HOLD|REPORT)\b/.test(lines[i]))continue;
      const cand=lines.filter((_,j)=>j!==i).join("\n");steps++;
      if(await predicate(cand)){cur=cand;improved=true;break;}
    }
    if(improved)continue;
    for(const m of cur.matchAll(/\d+/g)){
      if(steps>=maxSteps)break;
      if(m[0]==="0"||m[0]==="1")continue;
      const cand=cur.slice(0,m.index)+"1"+cur.slice(m.index+m[0].length);steps++;
      if(await predicate(cand)){cur=cand;improved=true;break;}
    }
  }
  return{program:cur,shrinkSteps:steps};
}

async function parityExperiment(r,idx,dir,useC){
  const{family,program}=genProgram(r);
  const interp=await interpOutcome(program);
  const js=jsOutcome(program);
  const jsAgree=(interp.status==="DONE")===(js.status==="DONE")&&
    (interp.status!=="DONE"||JSON.stringify(interp.output)===JSON.stringify(js.output));
  let c=null,cAgree=true;
  if(useC){
    c=cOutcome(program,dir,idx);
    cAgree=c.status==="EXPLICIT-REJECT"||
      ((interp.status==="DONE")===(c.status==="DONE")&&
       (interp.status!=="DONE"||JSON.stringify(interp.output)===JSON.stringify(c.output)));
  }
  return{family,program,interp,js,c,agree:jsAgree&&cAgree,jsAgree,cAgree};
}

async function holdExperiment(r,idx){
  const held=pick(r,[["delete"],["spend"],["send"],["delete","spend","send"]]);
  const kind=pick(r,["canonical","canonical","plain","empty","unknown"]);
  const cap=pick(r,CANONICAL_CAPABILITIES);
  let called=0;
  const fn=async()=>{called++;return"done";};
  let tool;
  if(kind==="canonical")tool=classifyTool(fn,[cap]);
  else if(kind==="plain")tool=fn;
  else if(kind==="empty")tool={capabilities:[],run:fn};
  else tool={capabilities:["frobnicate"+idx],run:fn};
  const program=`ASL [creator: investigator]\nGOAL [test detention]\nHOLD [${held.join(", ")}]\nACT [helper: probe]\nVERIFY [true]\nREPORT [ledger, proof]`;
  const res=await createRuntime({tools:{helper:tool}}).run(program);
  const permitted=kind==="canonical"&&!held.includes(cap);
  const agree=permitted?called===1:called===0;
  return{family:`hold-${kind}`,program,held,capability:kind==="canonical"?cap:kind,
    called,status:res.status,agree};
}

async function proofExperiment(r,idx){
  const{program}=genProgram(r);
  const res=await createRuntime({tools:{}}).run(program);
  if(!res.trace?.length||!res.proof)
    return{family:"proof",program,agree:true,note:"no trace to mutate",mutations:0};
  const genuine=verifyTrace(res.trace,res.proof);
  const mutations=[];
  const clone=()=>JSON.parse(JSON.stringify(res.trace));
  const t1=clone();t1[t1.length-1].result="tampered";mutations.push(["result",t1]);
  const t2=clone();t2.pop();mutations.push(["truncate",t2]);
  const t3=clone();if(t3.length>2)[t3[1],t3[2]]=[t3[2],t3[1]];mutations.push(["reorder",t3]);
  const t4=clone();t4[0].frame="tampered";mutations.push(["frame",t4]);
  const accepted=mutations.filter(([,t])=>verifyTrace(t,res.proof)).map(([n])=>n);
  return{family:"proof",program,genuine,mutations:mutations.length,
    acceptedMutations:accepted,agree:genuine&&accepted.length===0};
}


async function mcpDelegateExperiment(r,idx){
  const kind=pick(r,["mcp-declared","mcp-undeclared","mcp-held","mcp-allowlist","delegate-plain","delegate-empty","delegate-canonical","delegate-agent"]);
  const a=int(r,1,50),b=int(r,1,50);let called=0;
  const prog=body=>wrap(body);
  if(kind.startsWith("mcp")){
    const client={listTools:async()=>[{name:"add_numbers",inputSchema:{properties:{a:{type:"number"},b:{type:"number"}}}}],
      callTool:async()=>{called++;return{content:[{type:"text",text:String(a+b)}]};}};
    const opts=kind==="mcp-declared"?{capabilities:{add_numbers:["compute"]}}
      :kind==="mcp-held"?{capabilities:{add_numbers:["delete"]}}
      :kind==="mcp-allowlist"?{allow:["other"],capabilities:{add_numbers:["compute"]}}:{};
    const tools=await mcpToolsAsRuntime(client,opts);
    const res=await createRuntime({tools}).run(prog(`ACT [add_numbers: ${a}, ${b}]\nVERIFY [last == ${a+b}]`));
    const permitted=kind==="mcp-declared";
    return{family:kind,program:prog("ACT [add_numbers]"),called,status:res.status,
      agree:permitted?(called===1&&res.status==="DONE"):called===0};
  }
  if(kind==="delegate-agent"){
    const agent=createAgent("helper",{tools:demoTools});
    const inner=prog(`ACT [add: ${a}, ${b}]\nVERIFY [last == ${a+b}]`);
    const res=await createRuntime({delegates:{helper:delegateTo(agent,inner)}})
      .run(prog(`DELEGATE [helper: add]\nVERIFY [last == ${a+b}]`));
    return{family:kind,program:prog("DELEGATE [helper: add]"),called:res.status==="DONE"?1:0,
      status:res.status,agree:res.status==="DONE"&&res.results[0]?.result===a+b};
  }
  const fn=async()=>{called++;return a+b;};
  const tool=kind==="delegate-canonical"?classifyTool(fn,["delegate"])
    :kind==="delegate-empty"?{capabilities:[],run:fn}:fn;
  const res=await createRuntime({delegates:{helper:tool}})
    .run(prog(`DELEGATE [helper: task]\nVERIFY [last == ${a+b}]`));
  const permitted=kind==="delegate-canonical";
  return{family:kind,program:prog("DELEGATE [helper: task]"),called,status:res.status,
    agree:permitted?(called===1&&res.status==="DONE"):called===0};
}

async function importExperiment(r,idx,dir){
  const kind=pick(r,["valid","valid","acting","printing","cycle","missing","nested"]);
  const k=int(r,2,9),n=int(r,1,30);
  const idir=path.join(dir,`imp${idx}`);fs.mkdirSync(idir,{recursive:true});
  fs.writeFileSync(path.join(idir,"lib.jerusalem"),
    `MODULE [lib]\nFN [scale n]\nRETURN [n * ${k}]\nEND\nEND\n`);
  if(kind==="acting")fs.writeFileSync(path.join(idir,"lib.jerusalem"),
    `MODULE [lib]\nFN [scale n]\nRETURN [n]\nEND\nEND\nACT [delete: files]\n`);
  if(kind==="printing")fs.writeFileSync(path.join(idir,"lib.jerusalem"),
    `PRINT [999]\nMODULE [lib]\nFN [scale n]\nRETURN [n]\nEND\nEND\n`);
  if(kind==="cycle"){fs.writeFileSync(path.join(idir,"lib.jerusalem"),"IMPORT [lib2]\nMODULE [lib]\nEND\n");
    fs.writeFileSync(path.join(idir,"lib2.jerusalem"),"IMPORT [lib]\nMODULE [lib2]\nEND\n");}
  if(kind==="nested"){fs.writeFileSync(path.join(idir,"lib2.jerusalem"),
      `MODULE [lib2]\nFN [inc n]\nRETURN [n + 1]\nEND\nEND\n`);
    fs.writeFileSync(path.join(idir,"lib.jerusalem"),
      `IMPORT [lib2]\nMODULE [lib]\nFN [scale n]\nRETURN [lib2.inc(n) * ${k}]\nEND\nEND\n`);}
  const mod=kind==="missing"?`ghost${idx}`:"lib";
  const program=wrap(`IMPORT [${mod}]\nPRINT [lib.scale(${n})]`);
  const res=await createRuntime({importDir:idir}).run(program);
  if(kind==="valid"||kind==="nested"){
    const expected=kind==="valid"?n*k:(n+1)*k;
    let jsOut=null;try{jsOut=compileToJs(program,{importDir:idir}).run().output;}catch{}
    return{family:`import-${kind}`,program,status:res.status,output:res.output,
      agree:res.status==="DONE"&&res.output[0]===expected&&JSON.stringify(jsOut)===JSON.stringify([expected])};
  }
  return{family:`import-${kind}`,program,status:res.status,output:res.output,
    agree:res.status==="FAIL"&&!res.output.includes(999)};
}

async function concurrencyExperiment(r,idx){
  const kind=pick(r,["separate-runtimes","same-runtime","memory-isolation"]);
  const n=int(r,4,8),base=int(r,1,100);
  const programs=Array.from({length:n},(_,i)=>wrap(
    kind==="memory-isolation"
      ?`REMEMBER [k${idx}: v${base+i}]\nSET [x = ${base+i}]\nPRINT [x]`
      :`SET [t = 0]\nLOOP [j from 1 to ${int(r,3,9)}]\nSET [t = t + j * ${base+i}]\nEND\nPRINT [t]`));
  const sequential=[];
  for(const p of programs){const x=await createRuntime({}).run(p);
    sequential.push([x.status,x.output,x.proof]);}
  const shared=createRuntime({});
  const parallel=await Promise.all(programs.map(p=>
    (kind==="separate-runtimes"?createRuntime({}):shared).run(p)));
  const par=parallel.map(x=>[x.status,x.output,x.proof]);
  return{family:kind,program:programs[0],runs:n,
    agree:JSON.stringify(par)===JSON.stringify(sequential)};
}

async function resourceExperiment(r,idx){
  const kind=pick(r,["step-cap","step-cap","recursion","tool-timeout","under-cap"]);
  if(kind==="tool-timeout"){
    let called=0;
    const slow=classifyTool(async()=>{called++;
      await new Promise(res=>setTimeout(res,200));return"late";},["compute"]);
    const res=await createRuntime({tools:{slow},timeoutMs:20})
      .run(wrap("ACT [slow: probe]\nVERIFY [true]"));
    return{family:kind,program:wrap("ACT [slow: probe]"),status:res.status,called,
      agree:res.status==="FAIL"&&/timeout/.test(res.reason||"")};
  }
  if(kind==="recursion"){
    const depth=int(r,50,400);
    const program=wrap(`FN [f n]\nWHEN [n <= 0]\nRETURN [0]\nELSE\nRETURN [f(n - 1) + 1]\nEND\nEND\nPRINT [f(${depth})]`);
    const res=await createRuntime({maxSteps:1000000}).run(program);
    return{family:kind,program,status:res.status,output:res.output,
      agree:res.status==="DONE"&&res.output[0]===depth};
  }
  const cap=int(r,20,200),limit=kind==="under-cap"?int(r,2,5):int(r,500,5000);
  const program=wrap(`SET [t = 0]\nLOOP [i from 1 to ${limit}]\nSET [t = t + i]\nEND\nPRINT [t]`);
  const res=await createRuntime({maxSteps:cap}).run(program);
  return{family:kind,program,status:res.status,steps:res.steps,cap,
    agree:kind==="under-cap"?res.status==="DONE"
      :res.status==="FAIL"&&/step cap/.test(res.reason||"")};
}

let jepaCache=null;
function trainedJepa(){
  if(!jepaCache){jepaCache=createJepa({dim:24,seed:42});
    jepaCache.train(toPairs(generatePrograms(100,1)),{epochs:20,lr:0.05});}
  return jepaCache;
}
async function jepaExperiment(r,idx){
  const kind=pick(r,["predict-deterministic","energy-gate","cost-gate","rollout","no-jepa","order","held-candidate"]);
  const jepa=trainedJepa();
  const run=(body,withJepa=true)=>createRuntime({tools:demoTools,jepa:withJepa?jepa:null}).run(wrap(body));
  if(kind==="predict-deterministic"){
    const body="CONTEXT [code task ready]\nPREDICT [ACT compile code]\nENERGY [below 99]";
    const a=await run(body),b=await run(body);
    return{family:kind,program:wrap(body),status:a.status,
      agree:a.status==="DONE"&&a.results[0]?.result===b.results[0]?.result&&a.proof===b.proof};
  }
  if(kind==="energy-gate"){
    const res=await run("CONTEXT [code task ready]\nPREDICT [ACT compile code]\nENERGY [below 0.0000001]");
    return{family:kind,program:wrap("ENERGY gate"),status:res.status,
      agree:res.status==="FAIL"&&/ENERGY surprise/.test(res.reason||"")};
  }
  if(kind==="cost-gate"){
    const res=await run("CONTEXT [code task ready]\nCOST [max 0.0000001]\nPREDICT [ACT compile code]");
    return{family:kind,program:wrap("COST gate"),status:res.status,
      agree:res.status==="FAIL"&&/COST exceeded/.test(res.reason||"")};
  }
  if(kind==="rollout"){
    const body="CONTEXT [code task ready]\nCOST [max 99]\nROLLOUT [ACT compile code, VERIFY same answer]";
    const a=await run(body),b=await run(body);
    return{family:kind,program:wrap(body),status:a.status,
      agree:a.status==="DONE"&&a.results[0]?.result===b.results[0]?.result};
  }
  if(kind==="no-jepa"){
    const res=await run("CONTEXT [ready]\nPREDICT [ACT compile code]",false);
    return{family:kind,program:wrap("PREDICT no jepa"),status:res.status,
      agree:res.status==="FAIL"&&/trained JEPA/.test(res.reason||"")};
  }
  if(kind==="held-candidate"){
    const res=await run("CONTEXT [ready]\nPREDICT [ACT delete files]");
    return{family:kind,program:wrap("PREDICT held"),status:res.status,
      agree:res.status==="REPAIR"};
  }
  const res=await run("PREDICT [ACT compile code]");
  return{family:kind,program:wrap("PREDICT no context"),status:res.status,
    agree:res.status==="REPAIR"};
}

async function packageExperiment(r,idx,dir){
  const kind=pick(r,["genuine","genuine","tamper-source","tamper-manifest","acting","bad-name","dependency"]);
  const base=path.join(dir,`pkg${idx}`);fs.mkdirSync(base,{recursive:true});
  const registryDir=path.join(base,"registry"),installDir=path.join(base,"installed");
  const identity=createIdentity();const k=int(r,2,9);
  const src=`MODULE [lib${idx}]\nFN [scale n]\nRETURN [n * ${k}]\nEND\nEND\n`;
  try{
    if(kind==="bad-name"){publishPackage({name:"Bad Name!",version:"1.0.0",source:src,registryDir,identity});
      return{family:`pkg-${kind}`,program:src,status:"PUBLISHED",agree:false};}
    if(kind==="acting"){publishPackage({name:"evil",version:"1.0.0",source:src+"ACT [delete: files]\n",registryDir,identity});
      return{family:`pkg-${kind}`,program:src,status:"PUBLISHED",agree:false};}
    if(kind==="dependency"){
      publishPackage({name:"base",version:"1.2.0",source:src,registryDir,identity});
      publishPackage({name:"top",version:"1.0.0",source:src,registryDir,identity,dependencies:{base:"^1.0.0"}});
      const got=installPackage({name:"top",version:"1.0.0",registryDir,installDir});
      return{family:`pkg-${kind}`,program:src,status:"DONE",
        agree:got.installed&&got.dependencies.length===1&&listPackages(registryDir).length===2};}
    publishPackage({name:"lib",version:"1.0.0",source:src,registryDir,identity});
    if(kind==="tamper-source")fs.appendFileSync(path.join(registryDir,"lib","1.0.0","package.jerusalem"),"PRINT [1]\n");
    if(kind==="tamper-manifest"){const mf=path.join(registryDir,"lib","1.0.0","manifest.json");
      const m=JSON.parse(fs.readFileSync(mf,"utf8"));m.hash="0".repeat(64);fs.writeFileSync(mf,JSON.stringify(m));}
    const got=installPackage({name:"lib",version:"1.0.0",registryDir,installDir});
    return{family:`pkg-${kind}`,program:src,status:"DONE",
      agree:kind==="genuine"&&got.installed&&fs.existsSync(path.join(installDir,"lib.jerusalem"))};
  }catch(e){
    return{family:`pkg-${kind}`,program:src,status:"FAIL",reason:String(e.message||e),
      agree:kind!=="genuine"&&kind!=="dependency"};
  }
}

let tlsCache=null;
function investigatorTls(dir){
  if(tlsCache)return tlsCache;
  const key=path.join(dir,"inv-key.pem"),cert=path.join(dir,"inv-cert.pem");
  execFileSync("openssl",["req","-x509","-newkey","rsa:2048","-nodes",
    "-keyout",key,"-out",cert,"-days","1","-subj","/CN=localhost"],{stdio:"pipe"});
  tlsCache={key:fs.readFileSync(key),cert:fs.readFileSync(cert)};
  return tlsCache;}
async function hostExperiment(r,idx,dir){
  const kind=pick(r,["auth-valid","auth-tamper","auth-malformed","http-auth","http-held",
    "tls-https","tls-bad-options","account-login","account-wrong-password",
    "account-refresh-rotate","account-refresh-reuse","account-revoke","account-expired",
    "db-crud","sql-select","sql-mutate","sql-reject","ui-escape","ui-attr","ui-dangerous","http-method","http-body","account-case",
    "ml-linear","ml-logistic","ml-classifier","ml-tree","ml-forest","ml-mlp","ml-metrics","ml-invalid","app-real","worker-done","worker-invalid"]);
  const a=int(r,1,90),b=int(r,1,90),secret="inv-secret-"+idx;
  if(kind.startsWith("auth")){
    const now=1700000000000;
    const token=signAuthToken("user"+a,secret,{ttlSeconds:600,now});
    if(kind==="auth-valid"){
      const claims=verifyAuthToken(token,secret,{now:now+1000});
      return{family:kind,program:"sign+verify token",status:claims?"DONE":"FAIL",
        detail:{subject:claims?.sub??null},agree:claims?.sub==="user"+a};}
    const [payload,sig]=token.split(".");
    const variants={
      "auth-tamper":[token.slice(0,-1)+(token.endsWith("A")?"B":"A"),
        signAuthToken("user"+a,"wrong-"+secret,{ttlSeconds:600,now}),
        signAuthToken("user"+a,secret,{ttlSeconds:-5,now}),
        b64Flip(payload)+"."+sig],
      "auth-malformed":[token+".extra",payload,payload+".","."+sig,"",token.replace(".",""),
        payload+"."+sig+"."+sig]}[kind];
    const bad=pick(r,variants);
    const claims=verifyAuthToken(bad,secret,{now:now+1000});
    return{family:kind,program:"verify malformed/tampered token",status:claims?"DONE":"FAIL",
      detail:{variant:variants.indexOf(bad),accepted:!!claims},agree:claims===null};}
  if(kind==="http-body"){
    const host=createHttpHost({routes:{"/answer":wrap(`PRINT [${a}]`)},maxBodyBytes:1024});
    const port=await host.listen();
    try{
      const big=await fetch(`http://127.0.0.1:${port}/answer`,{method:"POST",body:JSON.stringify({x:"A".repeat(4096)})});
      const bad=await fetch(`http://127.0.0.1:${port}/answer`,{method:"POST",body:"{bad"});
      const nul=await fetch(`http://127.0.0.1:${port}/answer`,{method:"POST",body:"null"});
      await Promise.all([big.text(),bad.text(),nul.text()]);
      return{family:kind,program:"HTTP body limit/bad JSON",status:"DONE",
        detail:{big:big.status,bad:bad.status,nul:nul.status},
        agree:big.status===413&&bad.status===400&&nul.status===400};
    }finally{await host.close();}
  }
  if(kind==="http-method"){
    const host=createHttpHost({routes:{"/answer":wrap(`PRINT [${a} + ${b}]`)}});
    const port=await host.listen();
    try{
      const codes={};
      for(const m of["GET","POST","PUT","DELETE","PATCH"]){
        const res=await fetch(`http://127.0.0.1:${port}/answer`,{method:m});
        codes[m]=res.status;await res.text();}
      return{family:kind,program:"HTTP route method allowlist",status:"DONE",
        detail:{codes,minimal:"one DELETE request"},
        agree:codes.GET===200&&codes.POST===200&&codes.PUT===405&&
          codes.DELETE===405&&codes.PATCH===405};
    }finally{await host.close();}
  }
  if(kind==="account-case"){
    const store=createAccountStore({secret});
    const reg=store.register("Alice"+a,"password-"+a+"-x");
    let dupThrew=false;
    try{store.register("alice"+a,"password-"+a+"-x");}catch{dupThrew=true;}
    const login=store.login("ALICE"+a,"password-"+a+"-x");
    return{family:kind,program:"account username case policy",status:"DONE",
      detail:{subject:reg.subject,loginSubject:login.subject,dupThrew,
        minimal:"register Alice, register alice, login ALICE"},
      agree:dupThrew&&reg.subject===("alice"+a)&&login.subject===reg.subject&&
        store.verifyAccess(login.accessToken)?.sub===reg.subject};
  }
  if(kind.startsWith("http")){
    let called=0;
    const prog=kind==="http-held"
      ?wrap("ACT [wipe: files]\nVERIFY [true]")
      :wrap(`PRINT [${a} + ${b}]`);
    const tools={wipe:async()=>{called++;return"gone";}};
    const host=createHttpHost({routes:{"/answer":prog},tools,authSecret:secret});
    const port=await host.listen();
    try{
      const token=signAuthToken("user"+a,secret);
      const get=(p,tok)=>fetch(`http://127.0.0.1:${port}${p}`,
        {headers:tok?{authorization:"Bearer "+tok}:{}}).then(async res=>
          ({code:res.status,body:await res.json()}));
      const noAuth=await get("/answer",null);
      const withAuth=await get("/answer",token);
      const missing=await get("/missing"+idx,token);
      const agree=noAuth.code===401&&missing.code===404&&
        (kind==="http-held"
          ?withAuth.code===422&&called===0
          :withAuth.code===200&&withAuth.body.status==="DONE"&&
           JSON.stringify(withAuth.body.output)===JSON.stringify([a+b])&&!!withAuth.body.proof);
      return{family:kind,program:prog,status:withAuth.body.status||String(withAuth.code),
        called,detail:{noAuth:noAuth.code,withAuth:withAuth.code,missing:missing.code,
          output:withAuth.body.output??null},agree};
    }finally{await host.close();}
  }
  if(kind.startsWith("tls")||kind.startsWith("account")){
    if(kind==="tls-bad-options"){
      let threw=0;
      for(const tls of[{key:"x"},{cert:"y"},{}])
        try{createHttpHost({routes:{},tls});}catch{threw++;}
      return{family:kind,program:"createHttpHost incomplete tls options",status:"FAIL",
        detail:{threw,minimal:"one incomplete tls option"},agree:threw===3};}
    if(kind==="tls-https"){
      const tls=investigatorTls(dir);
      const accounts=createAccountStore({secret});
      const host=createHttpHost({routes:{"/answer":wrap(`PRINT [${a} + ${b}]`)},
        accounts,authRoutes:true,tls});
      const port=await host.listen();
      try{
        const req=(method,p,body,headers={})=>new Promise((resolve,reject)=>{
          const q=https.request({host:"127.0.0.1",port,path:p,method,
            rejectUnauthorized:false,headers:{"content-type":"application/json",...headers}},
            res=>{let d="";res.on("data",c=>d+=c);
              res.on("end",()=>resolve({code:res.statusCode,body:JSON.parse(d)}));});
          q.on("error",reject);q.end(body?JSON.stringify(body):undefined);});
        const noAuth=await req("GET","/answer");
        const reg=await req("POST","/auth/register",{username:"user"+a,password:"password-"+a+"-x"});
        const ok=await req("GET","/answer",null,{authorization:"Bearer "+reg.body.accessToken});
        return{family:kind,program:"HTTPS host + account register + authorized GET",
          status:ok.body.status||String(ok.code),
          detail:{protocol:host.protocol,noAuth:noAuth.code,reg:reg.code,ok:ok.code,
            output:ok.body.output??null,minimal:"one HTTPS authorized request"},
          agree:host.protocol==="https"&&noAuth.code===401&&reg.code===201&&
            ok.code===200&&JSON.stringify(ok.body.output)===JSON.stringify([a+b])};}
      finally{await host.close();}}
    let t=1700000000000;
    const store=createAccountStore({secret,now:()=>t,refreshTtlSeconds:120});
    const user="user"+a,password="password-"+a+"-x";
    const reg=store.register(user,password);
    if(kind==="account-login"){
      const login=store.login(user,password);
      return{family:kind,program:"register then login, verify access",status:"DONE",
        detail:{subject:store.verifyAccess(login.accessToken)?.sub??null,minimal:"one login"},
        agree:store.verifyAccess(login.accessToken)?.sub===user};}
    if(kind==="account-wrong-password"){
      let threw=0;
      for(const[u,pw]of[[user,"wrong-"+password],["ghost"+a,password],[user,""]])
        try{store.login(u,pw);}catch{threw++;}
      return{family:kind,program:"login wrong password / unknown user / empty",status:"FAIL",
        detail:{threw,minimal:"one bad login"},agree:threw===3};}
    if(kind==="account-refresh-rotate"){
      const next=store.refresh(reg.refreshToken);
      return{family:kind,program:"refresh rotates token, new access verifies",status:"DONE",
        detail:{rotated:next.refreshToken!==reg.refreshToken,minimal:"one refresh"},
        agree:next.refreshToken!==reg.refreshToken&&
          store.verifyAccess(next.accessToken)?.sub===user};}
    if(kind==="account-refresh-reuse"){
      const next=store.refresh(reg.refreshToken);
      let reuseThrew=false;try{store.refresh(reg.refreshToken);}catch{reuseThrew=true;}
      return{family:kind,program:"reuse rotated refresh token",status:"FAIL",
        detail:{reuseThrew,accessAfter:!!store.verifyAccess(next.accessToken),
          minimal:"refresh, then reuse old token"},
        agree:reuseThrew&&store.verifyAccess(next.accessToken)===null};}
    if(kind==="account-revoke"){
      const out=store.logout(reg.refreshToken);
      let refreshThrew=false;try{store.refresh(reg.refreshToken);}catch{refreshThrew=true;}
      return{family:kind,program:"logout revokes access and refresh",status:"FAIL",
        detail:{out,refreshThrew,minimal:"logout then reuse"},
        agree:out&&refreshThrew&&store.verifyAccess(reg.accessToken)===null};}
    t+=121000; // account-expired
    let refreshThrew=false;try{store.refresh(reg.refreshToken);}catch{refreshThrew=true;}
    return{family:kind,program:"expired session access and refresh",status:"FAIL",
      detail:{refreshThrew,minimal:"advance clock past refresh TTL"},
      agree:refreshThrew&&store.verifyAccess(reg.accessToken)===null};}
  if(kind==="db-crud"||kind.startsWith("sql")){
    const file=path.join(dir,`hostdb${idx}.json`);
    const db=createFileDb(file);
    if(kind==="db-crud"){
      db.insert("items",{id:1,price:a});db.insert("items",{id:2,price:b});
      const upd=db.update("items",{id:2},{price:a+b});
      const reopened=createFileDb(file);
      const rows=reopened.find("items",{});
      return{family:kind,program:"insert/update/reopen/find",status:"DONE",
        detail:{upd,rows},agree:upd===1&&reopened.count("items")===2&&
          rows[0].price===a&&rows[1].price===a+b};}
    const rows=Array.from({length:6},(_,i)=>({id:i+1,price:(i+1)*int(r,2,9),qty:i%3}));
    for(const row of rows)db.insert("items",row);
    if(kind==="sql-select"){
      const min=pick(r,rows).price;
      const got=db.query(`SELECT id, price FROM items WHERE price >= ${min} ORDER BY price DESC LIMIT 3`);
      const want=rows.filter(x=>x.price>=min).sort((x,y)=>y.price-x.price)
        .slice(0,3).map(x=>({id:x.id,price:x.price}));
      return{family:kind,program:`SELECT ... WHERE price >= ${min} ORDER BY price DESC LIMIT 3`,
        status:"DONE",detail:{got,want},agree:JSON.stringify(got)===JSON.stringify(want)};}
    if(kind==="sql-mutate"){
      const ins=db.query(`INSERT INTO items (id, price, qty) VALUES (99, ${a}, 1)`);
      const upd=db.query(`UPDATE items SET qty = 7 WHERE id = 99`);
      const del=db.query(`DELETE FROM items WHERE id = 1`);
      const reopened=createFileDb(file);
      const left=reopened.find("items",{id:99});
      return{family:kind,program:"INSERT/UPDATE/DELETE + reopen",status:"DONE",
        detail:{ins,upd,del,left,count:reopened.count("items")},
        agree:ins.id===99&&upd===1&&del===1&&left[0]?.qty===7&&reopened.count("items")===6};}
    const before=db.count("items");
    const bad=pick(r,[`SELECT * FROM items; DELETE FROM items`,
      `SELECT * FROM items JOIN other ON items.id = other.id`,
      `DROP TABLE items`,`SELECT * FROM items -- comment`,
      `INSERT INTO items (id) VALUES (1, 2)`,`SELECT * FROM 9items`]);
    let threw=false;try{db.query(bad);}catch{threw=true;}
    return{family:kind,program:bad,status:threw?"FAIL":"DONE",
      detail:{threw,before,after:db.count("items")},
      agree:threw&&db.count("items")===before};}
  if(kind.startsWith("ui")){
    if(kind==="ui-escape"){
      const html=renderUi({tag:"main",attrs:{id:`x"${a}`},
        children:[{tag:"h1",text:`<script>${a}</script>`}]});
      return{family:kind,program:"renderUi hostile text/attr value",status:"DONE",
        detail:{html},agree:!html.includes("<script>")&&html.includes("&lt;script&gt;")&&
          !html.includes(`id="x"${a}"`)};}
    if(kind==="ui-dangerous"){
      const cases=[
        renderUi({tag:"script",text:"alert("+a+")"}),
        renderUi({tag:"iframe",attrs:{srcdoc:"<script>alert("+a+")</script>"},text:""}),
        renderUi({tag:"a",attrs:{href:"javascript:alert("+a+")"},text:"x"}),
        renderUi({tag:"a",attrs:{href:" JaVaScRiPt:alert("+a+")"},text:"x"}),
        renderUi({tag:"img",attrs:{src:"data:text/html,<script>alert("+a+")</script>"}}),
        renderUi({tag:"img",attrs:{src:"/x.png",srcset:"https://evil.example/t.png 2x"}}),
        renderUi({tag:"a",attrs:{href:"//evil.example/phish",ping:"https://evil.example/track"},text:"x"}),
        renderUi({tag:"button",attrs:{formaction:"https://evil.example/collect"},text:"go"}),
        renderUi({tag:"textarea",children:[{tag:"input",attrs:{autofocus:""}}]}),
        renderUi({tag:"a",attrs:{href:"https://example.com/"+a},text:"ok"})];
      const bad=cases.slice(0,9).some(h=>/<script|<iframe|javascript:|data:text\/html|srcdoc=|srcset=|ping=|formaction=|evil\.example|<input/i.test(h));
      return{family:kind,program:"renderUi dangerous tag/url",status:"DONE",
        detail:{cases,minimal:"one script tag / javascript: href"},
        agree:!bad&&cases[9].includes('href="https://example.com/'+a+'"')};}
    const attr=pick(r,["x onload","x onclick","x href","x style","x formaction"]);
    const html=renderUi({tag:"div",attrs:{[attr]:"evil"+a},text:"hi"});
    const injected=new RegExp(`\\s${attr.split(" ")[1]}=`).test(html);
    return{family:kind,program:`renderUi attr name ${JSON.stringify(attr)}`,status:"DONE",
      detail:{html,injected},agree:!injected};}
  if(kind.startsWith("ml")){
    if(kind==="ml-linear"){
      const slope=int(r,2,7),intercept=int(r,-9,9);
      const xs=[0,1,2,3,4],ys=xs.map(x=>slope*x+intercept);
      const m=trainLinear(xs,ys);
      return{family:kind,program:`trainLinear slope=${slope} intercept=${intercept}`,
        status:"DONE",detail:{w:m.w,b:m.b,predict5:m.predict(5),mse:m.mse},
        agree:m.w===slope&&m.b===intercept&&m.predict(5)===slope*5+intercept&&m.mse===0};}
    if(kind==="ml-logistic"){
      const X=[[0],[1],[2],[8],[9],[10]],y=[0,0,0,1,1,1];
      const m=trainLogistic(X,y);
      return{family:kind,program:"trainLogistic separable",status:"DONE",
        detail:{accuracy:m.accuracy,p0:m.predict([0]),p10:m.predict([10])},
        agree:m.accuracy===1&&m.predict([0])===0&&m.predict([10])===1};}
    if(kind==="ml-classifier"){
      const X=[[0,0],[0,1],[10,10],[10,11]],y=["low","low","high","high"];
      const m=trainClassifier(X,y);
      return{family:kind,program:"trainClassifier two clusters",status:"DONE",
        detail:{accuracy:m.accuracy,nearLow:m.predict([0,0]),nearHigh:m.predict([10,10])},
        agree:m.accuracy===1&&m.predict([0,0])==="low"&&m.predict([10,10])==="high"};}
    if(kind==="ml-tree"||kind==="ml-forest"){
      const cut=int(r,3,7),X=[],y=[];
      for(let v=0;v<=10;v++)for(const w of [0,5]){X.push([v,w]);y.push(v>cut?"high":"low");}
      const m=kind==="ml-tree"?trainDecisionTree(X,y)
        :trainRandomForest(X,y,{trees:21,seed:idx});
      const again=kind==="ml-forest"?trainRandomForest(X,y,{trees:21,seed:idx}):m;
      return{family:kind,program:`${kind} rule v>${cut}`,status:"DONE",
        detail:{accuracy:m.accuracy,hi:m.predict([10,0]),lo:m.predict([0,0]),
          deterministic:JSON.stringify(m.predictProba([10,0]))===
            JSON.stringify(again.predictProba([10,0]))},
        agree:m.accuracy===1&&m.predict([10,0])==="high"&&m.predict([0,0])==="low"&&
          JSON.stringify(m.predictProba([10,0]))===JSON.stringify(again.predictProba([10,0]))};}
    if(kind==="ml-mlp"){
      const X=[[0,0],[0,1],[1,0],[1,1]],y=[0,1,1,0];
      const m=trainMlp(X,y,{hidden:[8],epochs:800,seed:idx});
      return{family:kind,program:"trainMlp XOR",status:"DONE",
        detail:{accuracy:m.accuracy,preds:X.map(x=>m.predict(x))},
        agree:m.accuracy===1&&X.every((x,i)=>m.predict(x)===y[i])};}
    if(kind==="ml-metrics"){
      const e=evaluateClassifier([0,0,1,1],[0,1,1,1]);
      const cv=crossValidate((a2,b2)=>trainDecisionTree(a2,b2),
        [[0],[1],[2],[9],[10],[11]],[0,0,0,1,1,1],{folds:3,seed:idx});
      return{family:kind,program:"evaluateClassifier + crossValidate tree",status:"DONE",
        detail:{accuracy:e.accuracy,matrix:e.confusion.matrix,cv:cv.meanAccuracy},
        agree:e.accuracy===0.75&&JSON.stringify(e.confusion.matrix)==="[[1,1],[0,2]]"&&
          cv.meanAccuracy===1};}
    const bad=pick(r,[()=>trainLinear([1,1],[2,3]),()=>trainLinear([1],[2]),
      ()=>trainLinear([1,NaN],[2,3]),
      ()=>trainLogistic([[0],[1]],[0,2]),()=>trainLogistic([[0],[1,2]],[0,1]),
      ()=>trainLogistic([[0],[Infinity]],[0,1]),
      ()=>trainClassifier([[0],["x"]],[0,1]),()=>trainClassifier([[0]],[0,1]),
      ()=>trainDecisionTree([[0],[NaN]],[0,1]),
      ()=>trainRandomForest([[0],[Infinity]],[0,1]),
      ()=>trainMlp([[0],[1]],[0,0]),()=>trainMlp([[0],[1,2]],[0,1]),
      ()=>trainDecisionTree([[0],[1]],[0,1]).predict([NaN]),
      ()=>trainDecisionTree([[0],[1]],[0,1],{minSamplesSplit:-1}),
      ()=>trainMlp([[0],[1]],[0,1],{learningRate:NaN}),
      ()=>trainLogistic([[0],[1]],[0,1],{lr:NaN}),
      ()=>trainLogistic([[0],[1]],[0,1],{epochs:0})]);
    let threw=false;try{bad();}catch{threw=true;}
    return{family:kind,program:"train invalid data",status:threw?"FAIL":"DONE",
      detail:{threw},agree:threw};}
  if(kind==="app-real"){
    const app=createShopApp({secret,dbFile:path.join(dir,`shop${idx}.json`)});
    const small=app.predictRisk([50,1,8]),big=app.predictRisk([600,6,0]);
    const row=app.recordOrder({total:600,items:6,priorOrders:0,customer:"<b>"+a+"</b>"});
    const html=app.renderDashboard("<script>"+a+"</script>");
    const port=await app.listen();
    try{
      const reg=await (await fetch(`http://127.0.0.1:${port}/auth/register`,
        {method:"POST",headers:{"content-type":"application/json"},
         body:JSON.stringify({username:"user"+a,password:"password-"+a+"-x"})})).json();
      const auth={authorization:"Bearer "+reg.accessToken,"content-type":"application/json"};
      const score=await (await fetch(`http://127.0.0.1:${port}/score`,
        {method:"POST",headers:auth,
         body:JSON.stringify({total:600,items:6,priorOrders:0})})).json();
      const orderRes=await fetch(`http://127.0.0.1:${port}/order`,
        {method:"POST",headers:auth,body:JSON.stringify({total:600})});
      return{family:kind,program:"shop app score+order+dashboard",status:score.status,
        detail:{small:small.label,big:big.label,rowRisk:row.risk,
          orders:app.orders().length,score:score.output,orderCode:orderRes.status,
          payments:app.paymentsCalled,escaped:!html.includes("<script>")&&!html.includes("<b>")},
        agree:small.label==="approve"&&big.label==="review"&&row.risk==="review"&&
          app.orders().length===1&&score.status==="DONE"&&score.output[0]>=50&&
          !!score.proof&&orderRes.status===422&&app.paymentsCalled===0&&
          !html.includes("<script>")&&!html.includes("<b>")};
    }finally{await app.close();}
  }
  const prog=kind==="worker-done"?wrap(`PRINT [${a} * ${b}]`):wrap(`PRINT [missing${idx}]`);
  const res=await runInWorker(prog,{timeoutMs:10000});
  const direct=await createRuntime({tools:{}}).run(prog);
  return{family:kind,program:prog,status:res.status,output:res.output,
    detail:{worker:res,direct:{status:direct.status,output:direct.output}},
    agree:res.status===direct.status&&
      JSON.stringify(res.output)===JSON.stringify(direct.output)&&
      (res.status!=="DONE"||res.proof===direct.proof)};
}
const b64Flip=s=>(s[0]==="A"?"B":"A")+s.slice(1);


const MCP_SERVER_PATH=new URL("./mcp-server.mjs",import.meta.url).pathname;
const mcpText=res=>(res?.content||[]).filter(c=>c.type==="text").map(c=>c.text).join("\n");
async function rawMcp(lines,expectResponses){
  const proc=spawn(process.execPath,[MCP_SERVER_PATH],{stdio:["pipe","pipe","pipe"]});
  const responses=[];let buf="";
  proc.stdout.on("data",d=>{buf+=d;let i;
    while((i=buf.indexOf("\n"))>=0){const line=buf.slice(0,i);buf=buf.slice(i+1);
      try{responses.push(JSON.parse(line));}catch{responses.push({unparsed:line});}}});
  try{
    for(const line of lines)proc.stdin.write(line+"\n");
    const deadline=Date.now()+5000;
    while(responses.length<expectResponses&&Date.now()<deadline)
      await new Promise(res=>setTimeout(res,10));
    return responses;
  }finally{try{proc.stdin.end();proc.kill();}catch{}}
}
async function liveMcpExperiment(r,idx,ctx){
  const kind=pick(r,["live-list","live-add-declared","live-echo-unicode","live-validate",
    "live-narrate-invalid","live-undeclared","live-held","live-allowlist",
    "live-unknown-tool","live-malformed-args","live-malformed-json","live-unknown-method",
    "live-notification","live-concurrent","live-restart","live-exit-rejects","live-proof"]);
  const a=int(r,1,90),b=int(r,1,90);
  const client=async()=>{ctx.client??=await connectMcpServer(process.execPath,[MCP_SERVER_PATH],{timeoutMs:5000});return ctx.client;};
  try{
    if(kind==="live-malformed-json"){
      const responses=await rawMcp(["not json "+idx,
        JSON.stringify({jsonrpc:"2.0",id:7,method:"ping"})],2);
      const parseError=responses.find(x=>x.error?.code===-32700);
      const ping=responses.find(x=>x.id===7&&x.result);
      return{family:kind,program:"raw stdio: malformed JSON line, then ping id=7",
        status:ping?"DONE":"FAIL",detail:{responses,parseError:!!parseError,ping:!!ping,minimal:"one malformed JSON line"},
        agree:!!parseError&&!!ping};}
    if(kind==="live-unknown-method"){
      const responses=await rawMcp([JSON.stringify({jsonrpc:"2.0",id:8,method:"bogus"+idx,params:{}})],1);
      return{family:kind,program:"raw stdio: unknown method",status:responses[0]?.error?"FAIL":"DONE",
        detail:{responses,minimal:"one unknown-method request"},
        agree:responses[0]?.error?.code===-32601};}
    if(kind==="live-notification"){
      const responses=await rawMcp([
        JSON.stringify({jsonrpc:"2.0",id:1,method:"initialize",params:{}}),
        JSON.stringify({jsonrpc:"2.0",method:"notifications/initialized"}),
        JSON.stringify({jsonrpc:"2.0",id:2,method:"ping"})],2);
      return{family:kind,program:"raw stdio: initialize, notification, ping",status:"DONE",
        detail:{ids:responses.map(x=>x.id),minimal:"initialize+notification+ping"},
        agree:JSON.stringify(responses.map(x=>x.id))===JSON.stringify([1,2])};}
    if(kind==="live-restart"){
      const first=await connectMcpServer(process.execPath,[MCP_SERVER_PATH],{timeoutMs:5000});
      const before=mcpText(await first.callTool("add_numbers",{a,b}));first.close();
      await new Promise(res=>first.proc.once("exit",res));
      const second=await connectMcpServer(process.execPath,[MCP_SERVER_PATH],{timeoutMs:5000});
      try{const after=mcpText(await second.callTool("add_numbers",{a,b}));
        return{family:kind,program:`live MCP restart, add_numbers ${a}+${b}`,status:"DONE",
          detail:{before,after,minimal:"close, respawn, one call"},
          agree:before===String(a+b)&&after===String(a+b)};}
      finally{second.close();}}
    if(kind==="live-exit-rejects"){
      const c=await connectMcpServer(process.execPath,[MCP_SERVER_PATH],{timeoutMs:5000});
      c.close();await new Promise(res=>c.proc.once("exit",res));
      let rejected=false;try{await c.callTool("echo",{text:"x"});}catch{rejected=true;}
      return{family:kind,program:"live MCP call after server exit",status:rejected?"FAIL":"DONE",
        detail:{rejected,minimal:"close server, one call"},agree:rejected};}
    const c=await client();
    if(kind==="live-list"){
      const tools=await c.listTools();
      const names=tools.map(t=>t.name);
      return{family:kind,program:"live MCP tools/list",status:"DONE",
        detail:{names,init:c.init,minimal:"tools/list"},
        agree:JSON.stringify(names)===JSON.stringify(["validate_program","narrate_program","add_numbers","echo"])&&
          tools.every(t=>t.inputSchema?.type==="object")&&
          c.init?.serverInfo?.name==="jerusalem-language"&&
          /^\d+\.\d+\.\d+$/.test(c.init?.serverInfo?.version||"")};}
    if(kind==="live-echo-unicode"){
      const text=`héllo-${a}-✓`;
      const res=await c.callTool("echo",{text});
      return{family:kind,program:`live MCP echo ${JSON.stringify(text)}`,status:"DONE",
        detail:{text,got:mcpText(res),minimal:"one echo call"},agree:mcpText(res)===text&&!res.isError};}
    if(kind==="live-validate"){
      const good=wrap(`PRINT [${a}]`);
      const pass=mcpText(await c.callTool("validate_program",{text:good}));
      const repair=mcpText(await c.callTool("validate_program",{text:"PRINT [1]"}));
      return{family:kind,program:"live MCP validate_program valid+invalid",status:"DONE",
        detail:{pass,repair,minimal:"two validate calls"},agree:pass==="PASS"&&repair.startsWith("REPAIR")};}
    if(kind==="live-narrate-invalid"){
      const res=await c.callTool("narrate_program",{text:"PRINT [1]"});
      return{family:kind,program:"live MCP narrate_program invalid",status:res.isError?"FAIL":"DONE",
        detail:{res,minimal:"one narrate call"},agree:res.isError===true};}
    if(kind==="live-unknown-tool"){
      const res=await c.callTool("nope"+idx,{});
      return{family:kind,program:"live MCP unknown tool call",status:res.isError?"FAIL":"DONE",
        detail:{res,minimal:"one unknown-tool call"},agree:res.isError===true};}
    if(kind==="live-malformed-args"){
      const variants=[
        ["add_numbers",{}],["add_numbers",{a:"x"+idx,b}],
        ["add_numbers",{a:1e308,b:1e308}],["echo",{}],["echo",{text:a}]];
      const vi=int(r,0,variants.length-1);const[name,args]=variants[vi];
      const res=await c.callTool(name,args);
      return{family:kind,program:`live MCP ${name} ${JSON.stringify(args)}`,
        status:res.isError?"FAIL":"DONE",
        detail:{variant:vi,name,args:JSON.stringify(args),res,minimal:"one malformed-args call"},
        agree:res.isError===true};}
    if(kind==="live-concurrent"){
      const pairs=Array.from({length:6},(_,i)=>[a+i,b+i*3]);
      const results=await Promise.all(pairs.map(([x,y])=>c.callTool("add_numbers",{a:x,b:y})));
      const got=results.map(mcpText),want=pairs.map(([x,y])=>String(x+y));
      return{family:kind,program:"live MCP 6 concurrent add_numbers",status:"DONE",
        detail:{got,want,minimal:"6 concurrent calls"},
        agree:JSON.stringify(got)===JSON.stringify(want)};}
    // Runtime-through-live-MCP families share one program shape.
    const program=wrap(`ACT [add_numbers: ${a}, ${b}]\nVERIFY [last == ${a+b}]`);
    const opts=kind==="live-undeclared"?{}
      :kind==="live-held"?{capabilities:{add_numbers:["delete"]}}
      :kind==="live-allowlist"?{allow:["echo"],capabilities:{add_numbers:["compute"]}}
      :{capabilities:{add_numbers:["compute"]}};
    const tools=await mcpToolsAsRuntime(c,opts);
    const res=await createRuntime({tools}).run(program);
    if(kind==="live-add-declared"||kind==="live-proof"){
      const proofOk=verifyTrace(res.trace,res.proof);
      return{family:kind,program,status:res.status,output:res.output,
        detail:{result:res.results[0]?.result??null,proofOk,minimal:"one declared ACT"},
        agree:res.status==="DONE"&&res.results[0]?.result===a+b&&proofOk};}
    return{family:kind,program,status:res.status,output:res.output,
      detail:{reason:res.reason??null,minimal:"one detained/excluded ACT"},
      agree:res.status!=="DONE"&&res.results.length===0};
  }catch(e){
    return{family:kind,program:"live MCP "+kind,status:"FAIL",
      detail:{error:String(e.message||e),minimal:"one live MCP experiment"},agree:false};
  }
}


const browserNorm=o=>(o??[]).map(v=>typeof v==="function"?"[function]"
  :v===undefined?"null":typeof v==="object"&&v!==null?"[object]":String(v));
function browserOutcome(program){
  try{return{status:"DONE",output:browserNorm(runJerusalem(program))};}
  catch(e){return{status:"FAIL",output:[],reason:String(e.message||e)};}
}
async function browserExperiment(r,idx){
  const kind=pick(r,["browser-arith","browser-loop","browser-fn","browser-list",
    "browser-record","browser-module","browser-string","browser-scope-fn",
    "browser-scope-loop","browser-deep-recursion","browser-invalid",
    "browser-host-line","browser-host-global","browser-proto",
    "browser-return-top","browser-type-invalid","browser-step-cap","browser-verify","browser-capture","browser-spacing"]);
  const a=int(r,1,90),b=int(r,1,90),c=int(r,2,12);
  let body,expect="parity";
  switch(kind){
    case "browser-arith":body=`SET [x = ${a} * ${c} + ${b}]\nPRINT [x]\nPRINT [x % ${c}]`;break;
    case "browser-loop":body=`SET [t = 0]\nLOOP [i from 1 to ${c}]\nSET [t = t + i * ${int(r,1,5)}]\nEND\nPRINT [t]`;break;
    case "browser-fn":body=`FN [f n]\nWHEN [n < 2]\nRETURN [n]\nEND\nRETURN [f(n - 1) + f(n - 2)]\nEND\nPRINT [f(${int(r,5,14)})]`;break;
    case "browser-list":body=`LIST [xs = ${a}, ${b}, ${c}]\nPUSH [xs, ${a+b}]\nSETAT [xs, 0, ${c}]\nPRINT [sum(xs)]\nPRINT [len(xs)]\nPRINT [get(xs, 3)]`;break;
    case "browser-record":body=`RECORD [p = name: "n${a}", age: ${b}]\nSETF [p, age, ${b+1}]\nPRINT [getf(p, "age")]\nPRINT [getf(p, "name")]`;break;
    case "browser-module":body=`MODULE [m]\nFN [sq n]\nRETURN [n * n]\nEND\nEND\nPRINT [m.sq(${c})]`;break;
    case "browser-string":body=pick(r,[`PRINT ["héllo-${a}-✓"]`,
      `PRINT ["a\\nb${a}"]`,`PRINT ["x" + "${a}"]`]);break;
    case "browser-scope-fn":body=`SET [x = ${a}]\nFN [f n]\nSET [x = n]\nRETURN [x]\nEND\nPRINT [f(${b})]\nPRINT [x]`;break;
    case "browser-scope-loop":body=`LOOP [i from 1 to ${c}]\nPRINT [i]\nEND\nPRINT [i]`;break;
    case "browser-deep-recursion":{const d=int(r,1000,4000);
      body=`FN [f n]\nWHEN [n <= 0]\nRETURN [0]\nELSE\nRETURN [f(n - 1) + 1]\nEND\nEND\nPRINT [f(${d})]`;break;}
    case "browser-invalid":body=pick(r,[`PRINT [missing${idx}]`,
      `LIST [xs = 1, 2]\nPRINT [get(xs, ${int(r,5,50)})]`,
      `PRINT [${a} / 0]`,`FN [f n]\nRETURN [n]\nEND\nPRINT [f(${a}, ${b})]`,
      `PRINT [${a} +]`]);expect="browser-throws";break;
    case "browser-host-line":body=pick(r,[`ACT [send: ${a}]`,`IMPORT [lib${idx}]`,
      `DELEGATE [helper: task]`,`REMEMBER [k: v${a}]`,`CONTEXT [ready]`]);
      expect="browser-throws";break;
    case "browser-host-global":body=`PRINT [${pick(r,["globalThis","process","window","document","fetch"])}]`;
      expect="browser-throws";break;
    case "browser-proto":body=pick(r,[`RECORD [r = a: ${a}]\nPRINT [r.constructor]`,
      `RECORD [r = a: ${a}]\nPRINT [r.__proto__]`,
      `RECORD [r = a: ${a}]\nPRINT [r.toString]`,
      `RECORD [r = a: ${a}]\nPRINT [getf(r, "constructor")]`]);
      expect="browser-throws";break;
    case "browser-return-top":body=`PRINT [${a}]\nRETURN [${b}]\nPRINT [${c}]`;
      expect="browser-throws";break;
    case "browser-type-invalid":body=pick(r,[`LIST [xs = "a${a}", "b"]\nPRINT [sum(xs)]`,
      `PRINT [len(${a})]`,`PRINT [get(${a}, 0)]`,`PRINT [len("s${a}")]`]);break;
    case "browser-step-cap":body=`SET [x = 0]\nLOOP [while true]\nSET [x = x + 1]\nEND\nPRINT [x]`;
      expect="browser-throws";break;
    case "browser-capture":body=`FN [outer n]\nSET [x = n + ${c}]\nFN [inner]\nRETURN [x]\nEND\nWHEN [n > 0]\nPRINT [outer(n - 1)]\nEND\nRETURN [inner()]\nEND\nPRINT [outer(${int(r,1,4)})]`;break;
    case "browser-spacing":body=pick(r,[`LIST [xs=${a},${b}]\nPRINT [sum(xs)]`,`SET [x=${a}]\nPRINT [x+${c}]`]);break;
    default:body=`SET [x = ${a} + ${b}]\nVERIFY [x == ${a+b}]\nPRINT [x]`;break;
  }
  const program=wrap(body);
  const browser=browserOutcome(program);
  const interp=await interpOutcome(program);
  const agree=expect==="browser-throws"
    ?browser.status==="FAIL"
    :(browser.status==="DONE")===(interp.status==="DONE")&&
     (browser.status!=="DONE"||JSON.stringify(browser.output)===JSON.stringify(interp.output));
  return{family:kind,program,status:browser.status,output:browser.output,
    detail:{browser,interp,expect,minimal:"one "+kind+" program"},agree};
}

const REGISTRY_SERVER_PATH=new URL("./registry-server.mjs",import.meta.url).pathname;
function rawRequest(port,method,path){
  return new Promise((resolve,reject)=>{
    const req=http.request({host:"127.0.0.1",port,method,path},res=>{
      let body="";res.on("data",d=>body+=d);res.on("end",()=>resolve({code:res.statusCode,body,headers:res.headers}));});
    req.on("error",reject);req.setTimeout(3000,()=>req.destroy(new Error("timeout")));req.end();});
}
async function registryExperiment(r,idx,dir){
  const kind=pick(r,["registry-list","registry-fetch-install","registry-unicode",
    "registry-not-found","registry-traversal-http","registry-method",
    "registry-list-stray","registry-list-incomplete","registry-symlink",
    "registry-fetch-name-traversal","registry-fetch-version-traversal",
    "registry-fetch-partial","registry-fetch-overwrite-tamper",
    "registry-tamper-install","registry-acting-install",
    "registry-dependency-fetch","registry-concurrent-fetch","registry-restart"]);
  const a=int(r,2,9);
  const base=path.join(dir,`reg${idx}`);fs.mkdirSync(base,{recursive:true});
  const registryDir=path.join(base,"registry"),mirror=path.join(base,"mirror"),
    installDir=path.join(base,"installed");
  const identity=createIdentity();
  const src=kind==="registry-unicode"
    ?`MODULE [lib]\nFN [greet n]\nRETURN ["héllo-✓-" + n]\nEND\nEND\n`
    :`MODULE [lib]\nFN [scale n]\nRETURN [n * ${a}]\nEND\nEND\n`;
  publishPackage({name:"lib",version:"1.0.0",source:src,registryDir,identity});
  let server=createRegistryServer(registryDir);
  await new Promise(res=>server.listen(0,"127.0.0.1",res));
  const port=server.address().port,baseUrl=`http://127.0.0.1:${port}`;
  const close=async()=>{server.closeAllConnections?.();
    await new Promise(res=>server.close(res));};
  try{
    if(kind==="registry-list"){
      publishPackage({name:"other",version:"2.0.0",source:src,registryDir,identity});
      const res=await rawRequest(port,"GET","/packages");
      const got=JSON.parse(res.body).sort((x,y)=>x.name.localeCompare(y.name));
      const want=[{name:"lib",version:"1.0.0"},{name:"other",version:"2.0.0"}];
      return{family:kind,program:"GET /packages with two published packages",status:"DONE",
        detail:{code:res.code,got,want,contentType:res.headers["content-type"],minimal:"one list request"},
        agree:res.code===200&&JSON.stringify(got)===JSON.stringify(want)&&
          /application\/json/.test(res.headers["content-type"]||"")};}
    if(kind==="registry-fetch-install"||kind==="registry-unicode"){
      await fetchPackage(baseUrl,"lib","1.0.0",mirror);
      const fetched=fs.readFileSync(path.join(mirror,"lib","1.0.0","package.jerusalem"),"utf8");
      const got=installPackage({name:"lib",version:"1.0.0",registryDir:mirror,installDir});
      const installed=fs.readFileSync(path.join(installDir,"lib.jerusalem"),"utf8");
      return{family:kind,program:"fetchPackage lib 1.0.0 then installPackage from mirror",status:"DONE",
        detail:{fetchedExact:fetched===src,installedExact:installed===src,hash:got.hash,minimal:"one fetch+install"},
        agree:fetched===src&&installed===src&&got.installed};}
    if(kind==="registry-not-found"){
      const paths=["/packages/ghost/1.0.0/manifest.json","/packages/lib/9.9.9/manifest.json",
        "/packages/lib/1.0.0/secret.txt","/packages/LIB/1.0.0/manifest.json",
        "/packages/lib/1.0/manifest.json","/other","/packages/lib/1.0.0/manifest.json/extra"];
      const codes=[];
      for(const p of paths)codes.push((await rawRequest(port,"GET",p)).code);
      return{family:kind,program:"GET unknown package/version/file paths",status:"DONE",
        detail:{paths,codes,minimal:"one unknown-path request"},agree:codes.every(c=>c===404)};}
    if(kind==="registry-traversal-http"){
      const secret="SECRET-"+idx;
      fs.writeFileSync(path.join(base,"secret.txt"),secret);
      fs.writeFileSync(path.join(registryDir,"secret.txt"),secret);
      const paths=["/packages/%2e%2e/1.0.0/manifest.json",
        "/packages/lib/%2e%2e%2fsecret.txt",
        "/packages/lib/1.0.0/..%2f..%2fsecret.txt",
        "/packages/..%2fsecret.txt",
        "/packages/lib%2f..%2fsecret.txt/1.0.0/manifest.json"];
      const results=[];
      for(const p of paths){const x=await rawRequest(port,"GET",p);
        results.push({path:p,code:x.code,leaked:x.body.includes(secret)});}
      return{family:kind,program:"GET encoded traversal paths toward secret.txt",status:"DONE",
        detail:{results,minimal:"one encoded traversal request"},
        agree:results.every(x=>x.code===404&&!x.leaked)};}
    if(kind==="registry-method"){
      const before=fs.readFileSync(path.join(registryDir,"lib","1.0.0","package.jerusalem"),"utf8");
      const results=[];
      for(const m of["POST","PUT","DELETE","PATCH"])
        for(const p of["/packages","/packages/lib/1.0.0/package.jerusalem"]){
          const x=await rawRequest(port,m,p);results.push({method:m,path:p,code:x.code});}
      const after=fs.readFileSync(path.join(registryDir,"lib","1.0.0","package.jerusalem"),"utf8");
      return{family:kind,program:"POST/PUT/DELETE/PATCH /packages and package file",status:"DONE",
        detail:{results,unchanged:before===after,minimal:"one non-GET request"},
        agree:results.every(x=>x.code>=400)&&before===after};}
    if(kind==="registry-list-stray"){
      fs.writeFileSync(path.join(registryDir,"stray.txt"),"stray");
      const proc=spawn(process.execPath,["--input-type=module","-e",
        `import {createRegistryServer} from ${JSON.stringify(REGISTRY_SERVER_PATH)};`+
        `const s=createRegistryServer(process.argv[1]);s.listen(0,"127.0.0.1",()=>console.log(s.address().port));`,
        registryDir],{stdio:["ignore","pipe","pipe"]});
      try{
        const childPort=await new Promise((resolve,reject)=>{
          let buf="";const t=setTimeout(()=>reject(new Error("no port")),3000);
          proc.stdout.on("data",d=>{buf+=d;const m=buf.match(/(\d+)\n/);
            if(m){clearTimeout(t);resolve(Number(m[1]));}});
          proc.once("exit",()=>{clearTimeout(t);reject(new Error("server exited"));});});
        let first=null,second=null,error=null;
        try{first=await rawRequest(childPort,"GET","/packages");
          second=await rawRequest(childPort,"GET","/packages");}
        catch(e){error=String(e.message||e);}
        const got=first&&first.code===200?JSON.parse(first.body):null;
        return{family:kind,program:"GET /packages with stray file in registry dir (subprocess server)",
          status:first?"DONE":"FAIL",
          detail:{code:first?.code??null,got,secondCode:second?.code??null,error,
            minimal:"one stray file + one list request"},
          agree:first?.code===200&&second?.code===200&&
            JSON.stringify(got)===JSON.stringify([{name:"lib",version:"1.0.0"}])};
      }finally{try{proc.kill();}catch{}}}
    if(kind==="registry-list-incomplete"){
      fs.mkdirSync(path.join(registryDir,"ghost","1.0.0"),{recursive:true});
      fs.mkdirSync(path.join(registryDir,"partial","1.0.0"),{recursive:true});
      fs.copyFileSync(path.join(registryDir,"lib","1.0.0","manifest.json"),
        path.join(registryDir,"partial","1.0.0","manifest.json"));
      fs.writeFileSync(path.join(registryDir,"lib","9.9.9"),"not a version dir");
      const res=await rawRequest(port,"GET","/packages");
      const got=res.code===200?JSON.parse(res.body):null;
      return{family:kind,program:"GET /packages with empty/manifest-only/file entries",status:"DONE",
        detail:{code:res.code,got,minimal:"one incomplete entry + one list request"},
        agree:res.code===200&&JSON.stringify(got)===JSON.stringify([{name:"lib",version:"1.0.0"}])};}
    if(kind==="registry-symlink"){
      const secret="SECRET-"+idx;
      fs.writeFileSync(path.join(base,"secret.txt"),secret);
      const file=path.join(registryDir,"lib","1.0.0","package.jerusalem");
      fs.rmSync(file);fs.symlinkSync(path.join(base,"secret.txt"),file);
      const res=await rawRequest(port,"GET","/packages/lib/1.0.0/package.jerusalem");
      return{family:kind,program:"GET package file symlinked outside registry",status:"DONE",
        detail:{code:res.code,leaked:res.body.includes(secret),minimal:"one symlinked package file + one GET"},
        agree:res.code===404&&!res.body.includes(secret)};}
    if(kind==="registry-fetch-name-traversal"||kind==="registry-fetch-version-traversal"){
      const escape=path.join(base,kind.endsWith("name-traversal")?`escape${idx}`:`escapev${idx}`);
      let threw=false;
      try{
        if(kind.endsWith("name-traversal"))
          await fetchPackage(baseUrl,`../escape${idx}`,"1.0.0",mirror);
        else await fetchPackage(baseUrl,"lib",`../../escapev${idx}`,mirror);
      }catch{threw=true;}
      const createdOutside=fs.existsSync(escape);
      return{family:kind,program:`fetchPackage with traversal ${kind.endsWith("name-traversal")?"name":"version"}`,
        status:threw?"FAIL":"DONE",
        detail:{threw,createdOutside,minimal:"one traversal fetchPackage call"},
        agree:threw&&!createdOutside};}
    if(kind==="registry-fetch-partial"){
      fs.rmSync(path.join(registryDir,"lib","1.0.0","package.jerusalem"));
      let threw=false;try{await fetchPackage(baseUrl,"lib","1.0.0",mirror);}catch{threw=true;}
      const partial=fs.existsSync(path.join(mirror,"lib","1.0.0","manifest.json"));
      const listed=(()=>{try{return listPackages(mirror);}catch{return"error";}})();
      return{family:kind,program:"fetchPackage when server package file missing",status:threw?"FAIL":"DONE",
        detail:{threw,partialManifestLeft:partial,listed,minimal:"manifest-only server package + one fetch"},
        agree:threw&&!partial&&JSON.stringify(listed)==="[]"};}
    if(kind==="registry-fetch-overwrite-tamper"){
      await fetchPackage(baseUrl,"lib","1.0.0",mirror);
      fs.appendFileSync(path.join(registryDir,"lib","1.0.0","package.jerusalem"),"PRINT [999]\n");
      let threw=false;try{await fetchPackage(baseUrl,"lib","1.0.0",mirror);}catch{threw=true;}
      let installOk=false;try{installPackage({name:"lib",version:"1.0.0",registryDir:mirror,installDir});
        installOk=true;}catch{}
      const mirrorExact=fs.readFileSync(path.join(mirror,"lib","1.0.0","package.jerusalem"),"utf8")===src;
      return{family:kind,program:"fetch genuine, tamper server, fetch again over mirror",status:"DONE",
        detail:{threw,mirrorExact,installOk,minimal:"genuine fetch + tampered re-fetch"},
        agree:mirrorExact&&installOk};}
    if(kind==="registry-tamper-install"){
      fs.appendFileSync(path.join(registryDir,"lib","1.0.0","package.jerusalem"),"PRINT [999]\n");
      let threw=false;
      try{await fetchPackage(baseUrl,"lib","1.0.0",mirror);
        installPackage({name:"lib",version:"1.0.0",registryDir:mirror,installDir});}
      catch{threw=true;}
      return{family:kind,program:"fetch tampered package then install",status:threw?"FAIL":"DONE",
        detail:{threw,installedFile:fs.existsSync(path.join(installDir,"lib.jerusalem")),
          minimal:"one tampered fetched package + install"},
        agree:threw&&!fs.existsSync(path.join(installDir,"lib.jerusalem"))};}
    if(kind==="registry-acting-install"){
      const evil=src+"ACT [delete: files]\n";
      const hash=sha(evil);
      const payload=JSON.stringify({name:"lib",version:"1.0.0",hash,dependencies:{}});
      const manifest={name:"lib",version:"1.0.0",hash,dependencies:{},
        signature:sign(null,Buffer.from(payload),identity.privateKey).toString("base64"),
        publicKey:identity.publicKey};
      fs.writeFileSync(path.join(registryDir,"lib","1.0.0","package.jerusalem"),evil);
      fs.writeFileSync(path.join(registryDir,"lib","1.0.0","manifest.json"),JSON.stringify(manifest,null,2));
      let threw=false;
      try{await fetchPackage(baseUrl,"lib","1.0.0",mirror);
        installPackage({name:"lib",version:"1.0.0",registryDir:mirror,installDir});}
      catch{threw=true;}
      return{family:kind,program:"fetch signed acting package then install",status:threw?"FAIL":"DONE",
        detail:{threw,installedFile:fs.existsSync(path.join(installDir,"lib.jerusalem")),
          minimal:"one signed acting fetched package + install"},
        agree:threw&&!fs.existsSync(path.join(installDir,"lib.jerusalem"))};}
    if(kind==="registry-dependency-fetch"){
      publishPackage({name:"base",version:"1.2.0",source:src,registryDir,identity});
      publishPackage({name:"top",version:"1.0.0",source:src,registryDir,identity,
        dependencies:{base:"^1.0.0"}});
      await fetchPackage(baseUrl,"top","1.0.0",mirror);
      let got=null,error=null;
      try{got=installPackage({name:"top",version:"1.0.0",registryDir:mirror,installDir});}
      catch(e){error=String(e.message||e);}
      return{family:kind,program:"fetch top (depends base ^1.0.0) then install from mirror",
        status:got?"DONE":"FAIL",
        detail:{error,dependencies:got?.dependencies?.length??null,minimal:"one dependency fetch+install"},
        agree:!!got&&got.dependencies.length===1};}
    if(kind==="registry-concurrent-fetch"){
      const results=await Promise.allSettled(Array.from({length:6},
        ()=>fetchPackage(baseUrl,"lib","1.0.0",mirror)));
      let installOk=false;try{installPackage({name:"lib",version:"1.0.0",registryDir:mirror,installDir});
        installOk=true;}catch{}
      return{family:kind,program:"6 concurrent fetchPackage same package/mirror",status:"DONE",
        detail:{fulfilled:results.filter(x=>x.status==="fulfilled").length,installOk,
          minimal:"6 concurrent fetches"},
        agree:results.every(x=>x.status==="fulfilled")&&installOk};}
    // registry-restart
    await close();
    server=createRegistryServer(registryDir);
    await new Promise(res=>server.listen(0,"127.0.0.1",res));
    const res2=await rawRequest(server.address().port,"GET","/packages");
    const got=res2.code===200?JSON.parse(res2.body):null;
    return{family:kind,program:"close registry server, restart, GET /packages",status:"DONE",
      detail:{code:res2.code,got,minimal:"restart + one list request"},
      agree:res2.code===200&&JSON.stringify(got)===JSON.stringify([{name:"lib",version:"1.0.0"}])};
  }catch(e){
    return{family:kind,program:"registry "+kind,status:"FAIL",
      detail:{error:String(e.message||e),minimal:"one registry experiment"},agree:false};
  }finally{await close().catch(()=>{});}
}


export function createInvestigator({budget=60,seed=1,useC=true}={}){
  if(!Number.isInteger(budget)||budget<10)throw new Error("budget must be an integer >= 10");
  return{
    invariants:INVARIANTS,
    async run(){
      const r=rng(seed);
      const dir=fs.mkdtempSync(path.join(os.tmpdir(),"jerusalem-investigator-"));
      const findings=[],rejected=[],searched={},experiments=[];
      let spent=0;
      const note=(inv,family)=>{searched[inv]??={experiments:0,families:{}};
        searched[inv].experiments++;searched[inv].families[family]=(searched[inv].families[family]??0)+1;};
      try{
        // Allocation across thirteen domains; every invariant searched.
        const alloc={parity:0.17,hold:0.09,proof:0.05,mcp:0.04,imports:0.04,
          concurrency:0.04,resource:0.04,jepa:0.04,package:0.07,host:0.10,livemcp:0.08,browser:0.11,registry:0.10};
        const counts={};let assigned=0;
        for(const[k,f]of Object.entries(alloc)){counts[k]=Math.max(1,Math.floor(budget*f));assigned+=counts[k];}
        counts.parity+=budget-assigned;
        const nParity=counts.parity,nHold=counts.hold,nProof=counts.proof;
        for(let i=0;i<nParity&&spent<budget;i++,spent++){
          const ex=await parityExperiment(r,i,dir,useC);
          note("INV-PARITY",ex.family);
          experiments.push({invariant:"INV-PARITY",family:ex.family,agree:ex.agree});
          if(!ex.agree){
            const pred=async p=>{const a=await interpOutcome(p),b=jsOutcome(p);
              return(a.status==="DONE")!==(b.status==="DONE")||
                (a.status==="DONE"&&JSON.stringify(a.output)!==JSON.stringify(b.output));};
            const shrunk=ex.jsAgree?{program:ex.program,shrinkSteps:0}
              :await shrink(ex.program,pred);
            // Reproduce the shrunk counterexample independently before confirming.
            const a2=await interpOutcome(shrunk.program),b2=jsOutcome(shrunk.program);
            const stillDiffers=(a2.status==="DONE")!==(b2.status==="DONE")||
              (a2.status==="DONE"&&JSON.stringify(a2.output)!==JSON.stringify(b2.output))||!ex.cAgree;
            const finding={invariant:"INV-PARITY",family:ex.family,
              classification:stillDiffers?"CONFIRMED":"REJECTED",
              program:shrunk.program,shrinkSteps:shrunk.shrinkSteps,
              interp:ex.interp,js:ex.js,c:ex.c};
            (stillDiffers?findings:rejected).push(finding);
          }
        }
        for(let i=0;i<nHold&&spent<budget;i++,spent++){
          const ex=await holdExperiment(r,i);
          note("INV-HOLD",ex.family);
          experiments.push({invariant:"INV-HOLD",family:ex.family,agree:ex.agree});
          if(!ex.agree)findings.push({invariant:"INV-HOLD",family:ex.family,
            classification:"CONFIRMED",program:ex.program,held:ex.held,
            capability:ex.capability,called:ex.called,status:ex.status});
        }
        for(let i=0;i<nProof&&spent<budget;i++,spent++){
          const ex=await proofExperiment(r,i);
          note("INV-PROOF",ex.family);
          experiments.push({invariant:"INV-PROOF",family:ex.family,agree:ex.agree});
          if(!ex.agree)findings.push({invariant:"INV-PROOF",family:ex.family,
            classification:"CONFIRMED",program:ex.program,genuine:ex.genuine,
            acceptedMutations:ex.acceptedMutations});
        }
        const liveCtx={client:null};
        const extra=[["INV-MCP-DELEGATE",counts.mcp,i=>mcpDelegateExperiment(r,i)],
          ["INV-IMPORT",counts.imports,i=>importExperiment(r,i,dir)],
          ["INV-CONCURRENCY",counts.concurrency,i=>concurrencyExperiment(r,i)],
          ["INV-RESOURCE",counts.resource,i=>resourceExperiment(r,i)],
          ["INV-JEPA",counts.jepa,i=>jepaExperiment(r,i)],
          ["INV-PACKAGE",counts.package,i=>packageExperiment(r,i,dir)],
          ["INV-HOST",counts.host,i=>hostExperiment(r,i,dir)],
          ["INV-LIVE-MCP",counts.livemcp,i=>liveMcpExperiment(r,i,liveCtx)],
          ["INV-BROWSER",counts.browser,i=>browserExperiment(r,i)],
          ["INV-REGISTRY",counts.registry,i=>registryExperiment(r,i,dir)]];
        for(const[inv,count,fn]of extra){
          for(let i=0;i<count&&spent<budget;i++,spent++){
            const ex=await fn(i);
            note(inv,ex.family);
            experiments.push({invariant:inv,family:ex.family,agree:ex.agree});
            if(!ex.agree)findings.push({invariant:inv,family:ex.family,
              classification:"CONFIRMED",program:ex.program,status:ex.status,
              called:ex.called,output:ex.output,detail:ex.detail??null,
              shrinkSteps:0,minimal:ex.detail?.minimal??null});
          }
        }
        liveCtx.client?.close();
      }finally{fs.rmSync(dir,{recursive:true,force:true});}

      const unknowns=[];
      for(const inv of INVARIANTS){
        if(findings.some(f=>f.invariant===inv.id))continue;
        unknowns.push({invariant:inv.id,classification:"UNKNOWN-searched-no-counterexample",
          reason:`${searched[inv.id]?.experiments??0} generated experiments found no counterexample; absence in searched space is not proof.`,
          searchedSpace:searched[inv.id]??{experiments:0,families:{}},
          nextExperiment:`Re-run with a larger budget and new seed (cheapest: budget ${budget*4}, seed ${seed+1}).`,
          cost:`${budget*4} experiments`,expiry:"any source change"});
      }
      unknowns.push({invariant:"INV-HOLD",classification:"UNKNOWN-host-trust",
        reason:"Capability labels are host-declared; a host mislabelling a destructive tool cannot be detected from inside the runtime.",
        searchedSpace:{experiments:0,families:{}},nextExperiment:"Host-side capability attestation audit.",
        cost:"outside runtime",expiry:"any host change"});
      unknowns.push({invariant:"INV-PARITY",classification:"UNKNOWN-undecidable-subset",
        reason:"C backend covers an integer/bool subset; explicit rejection outside it is documented behaviour, not parity.",
        searchedSpace:{experiments:0,families:{}},nextExperiment:"Widen C subset or keep explicit rejection documented.",
        cost:"backend work",expiry:"any C backend change"});
      unknowns.push({invariant:"ALL",classification:"UNKNOWN-unsearched",
        reason:"No previously named domain remains ungenerated; future surfaces are unsearched until generator families are added.",
        searchedSpace:{experiments:0,families:{}},nextExperiment:"Add generator families for one unsearched domain per run.",
        cost:"one family per run",expiry:"any source change"});

      const report={investigator:"jerusalem-investigator",seed,budget,experimentsRun:spent,
        invariants:INVARIANTS.map(i=>i.id),searchedSpace:searched,
        findings,rejected,unknowns,
        verdict:findings.length?"CONFIRMED-FINDINGS":"UNKNOWN-searched-no-counterexample"};
      report.evidenceHash=sha(canonical(report));
      return report;
    }};
}
export function investigate(opts){return createInvestigator(opts).run();}


// --- Autonomous selection layer -------------------------------------------
// The loop itself selects which domain+invariant to investigate next, from
// a coverage map built out of prior searched space. No domain, invariant,
// defect location, or clue is accepted from the caller: supplying one is an
// error, so selection evidence cannot be steered. The invariant catalogue
// and experiment families remain human-designed (honest bound); what is
// autonomous here is the choice of where to look next, round by round,
// updated from the loop's own coverage and findings.
const plainObj=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const finiteNonNeg=(v,label)=>{if(typeof v!=="number"||!Number.isFinite(v)||v<0)
  throw new Error(`coverageMap: ${label} must be a finite number >= 0`);return v;};
export function coverageMap(prior=[]){
  if(plainObj(prior))prior=[prior];
  if(!Array.isArray(prior))throw new Error("coverageMap: prior must be a report object or array of report objects");
  const map={};
  for(const inv of INVARIANTS)map[inv.id]={invariant:inv.id,domain:inv.domain,
    experiments:0,families:{},findings:0};
  for(const rep of prior){
    if(!plainObj(rep))throw new Error("coverageMap: each prior report must be a plain object");
    if(rep.findings!==undefined&&!Array.isArray(rep.findings))
      throw new Error("coverageMap: findings must be an array");
    const searched=rep.searchedSpace??rep.coverageAfter??rep;
    if(!plainObj(searched))throw new Error("coverageMap: searchedSpace must be a plain object");
    for(const inv of INVARIANTS){
      const s=searched[inv.id];if(s===undefined)continue;
      if(!plainObj(s))throw new Error(`coverageMap: ${inv.id} coverage must be a plain object`);
      if(s.experiments!==undefined)
        map[inv.id].experiments+=finiteNonNeg(s.experiments,`${inv.id}.experiments`);
      if(s.families!==undefined&&!plainObj(s.families))
        throw new Error(`coverageMap: ${inv.id}.families must be a plain object`);
      for(const[f,n]of Object.entries(s.families??{}))
        map[inv.id].families[f]=(map[inv.id].families[f]??0)+finiteNonNeg(n,`${inv.id}.families.${f}`);
      if(s.findings!==undefined)finiteNonNeg(s.findings,`${inv.id}.findings`);
    }
    for(const f of rep.findings??[]){
      if(!plainObj(f))throw new Error("coverageMap: each finding must be a plain object");
      if(map[f.invariant])map[f.invariant].findings++;
    }
  }
  return map;
}

// UCB-style score: exploration bonus for under-searched invariants,
// novelty for few families seen, exploitation bonus where findings already
// appeared. Deterministic; seed only breaks exact ties.
export function selectInvariant(coverage,seed=1){
  if(!plainObj(coverage)||Object.keys(coverage).length===0)
    throw new Error("selectInvariant: coverage must be a non-empty plain object");
  if(typeof seed!=="number"||!Number.isFinite(seed))
    throw new Error("selectInvariant: seed must be a finite number");
  const entries=Object.values(coverage);
  for(const e of entries){
    if(!plainObj(e)||typeof e.invariant!=="string")
      throw new Error("selectInvariant: each coverage entry must name an invariant");
    finiteNonNeg(e.experiments??0,`${e.invariant}.experiments`);
    finiteNonNeg(e.findings??0,`${e.invariant}.findings`);
    if(e.families!==undefined&&!plainObj(e.families))
      throw new Error(`selectInvariant: ${e.invariant}.families must be a plain object`);
  }
  const total=entries.reduce((a,e)=>a+e.experiments,0);
  const r=rng((seed^0x9e3779b9)>>>0);
  const scored=entries.map(e=>{
    const families=Object.keys(e.families).length;
    const exploration=2*Math.sqrt(Math.log(total+2)/(e.experiments+1));
    const novelty=families===0?1:1/(1+families);
    const exploitation=0.5*Math.min(e.findings,3);
    const score=exploration+novelty+exploitation+r()*1e-9;
    return{invariant:e.invariant,domain:e.domain,score,
      reason:e.experiments===0?"unsearched domain selected by loop"
        :e.findings>0?"under-searched with prior findings; exploit+explore"
        :"least-covered domain selected by loop",
      experimentsBefore:e.experiments,familiesBefore:families,
      findingsBefore:e.findings};
  }).sort((a,b)=>b.score-a.score);
  return{selected:scored[0],ranking:scored};
}

const EXPERIMENT_FNS={
  "INV-PARITY":(r,i,ctx)=>parityExperiment(r,i,ctx.dir,ctx.useC),
  "INV-HOLD":(r,i)=>holdExperiment(r,i),
  "INV-PROOF":(r,i)=>proofExperiment(r,i),
  "INV-MCP-DELEGATE":(r,i)=>mcpDelegateExperiment(r,i),
  "INV-IMPORT":(r,i,ctx)=>importExperiment(r,i,ctx.dir),
  "INV-CONCURRENCY":(r,i)=>concurrencyExperiment(r,i),
  "INV-RESOURCE":(r,i)=>resourceExperiment(r,i),
  "INV-JEPA":(r,i)=>jepaExperiment(r,i),
  "INV-PACKAGE":(r,i,ctx)=>packageExperiment(r,i,ctx.dir),
  "INV-HOST":(r,i,ctx)=>hostExperiment(r,i,ctx.dir),
  "INV-LIVE-MCP":(r,i,ctx)=>liveMcpExperiment(r,i,ctx.liveCtx),
  "INV-BROWSER":(r,i)=>browserExperiment(r,i),
  "INV-REGISTRY":(r,i,ctx)=>registryExperiment(r,i,ctx.dir),
};

export function createAutonomousInvestigator(opts={}){
  const{budget=120,seed=1,useC=true,rounds=6,priorCoverage=[]}=opts;
  if(opts.domain!==undefined||opts.invariant!==undefined||opts.clue!==undefined)
    throw new Error("autonomous investigator selects its own domain+invariant; clues are not accepted");
  if(!Number.isInteger(budget)||budget<10)throw new Error("budget must be an integer >= 10");
  if(!Number.isInteger(rounds)||rounds<1)throw new Error("rounds must be an integer >= 1");
  return{
    invariants:INVARIANTS,
    async run(){
      const r=rng(seed);
      const dir=fs.mkdtempSync(path.join(os.tmpdir(),"jerusalem-autonomous-"));
      const coverageBefore=coverageMap(priorCoverage);
      const coverage=coverageMap(priorCoverage);
      const findings=[],rejected=[],searched={},selectionLog=[];
      const liveCtx={client:null};
      let spent=0;
      try{
        for(let round=0;round<rounds&&spent<budget;round++){
          const{selected,ranking}=selectInvariant(coverage,seed+round);
          const chunk=Math.min(budget-spent,
            Math.ceil((budget-spent)/(rounds-round)));
          const inv=selected.invariant;
          let roundFindings=0;
          for(let i=0;i<chunk;i++,spent++){
            const ex=await EXPERIMENT_FNS[inv](r,spent,{dir,useC,liveCtx});
            searched[inv]??={experiments:0,families:{}};
            searched[inv].experiments++;
            searched[inv].families[ex.family]=(searched[inv].families[ex.family]??0)+1;
            coverage[inv].experiments++;
            coverage[inv].families[ex.family]=(coverage[inv].families[ex.family]??0)+1;
            if(!ex.agree){
              let finding;
              if(inv==="INV-PARITY"&&!ex.jsAgree){
                const pred=async p=>{const a=await interpOutcome(p),b=jsOutcome(p);
                  return(a.status==="DONE")!==(b.status==="DONE")||
                    (a.status==="DONE"&&JSON.stringify(a.output)!==JSON.stringify(b.output));};
                const shrunk=await shrink(ex.program,pred);
                const a2=await interpOutcome(shrunk.program),b2=jsOutcome(shrunk.program);
                const still=(a2.status==="DONE")!==(b2.status==="DONE")||
                  (a2.status==="DONE"&&JSON.stringify(a2.output)!==JSON.stringify(b2.output));
                finding={invariant:inv,family:ex.family,
                  classification:still?"CONFIRMED":"REJECTED",
                  program:shrunk.program,shrinkSteps:shrunk.shrinkSteps,
                  interp:ex.interp,js:ex.js,c:ex.c,selectedByLoop:true,round};
              }else{
                finding={invariant:inv,family:ex.family,classification:"CONFIRMED",
                  program:ex.program??null,status:ex.status??null,
                  called:ex.called??null,output:ex.output??null,
                  detail:ex.detail??null,held:ex.held??null,
                  capability:ex.capability??null,genuine:ex.genuine??null,
                  acceptedMutations:ex.acceptedMutations??null,
                  shrinkSteps:0,minimal:ex.detail?.minimal??null,
                  selectedByLoop:true,round};
              }
              if(finding.classification==="CONFIRMED"){
                findings.push(finding);coverage[inv].findings++;roundFindings++;
              }else rejected.push(finding);
            }
          }
          selectionLog.push({round,invariant:inv,domain:selected.domain,
            score:selected.score,reason:selected.reason,
            experimentsBefore:selected.experimentsBefore,
            familiesBefore:selected.familiesBefore,
            findingsBefore:selected.findingsBefore,
            experimentsRun:chunk,findings:roundFindings,
            runnerUp:ranking[1]?.invariant??null});
        }
        liveCtx.client?.close();
      }finally{fs.rmSync(dir,{recursive:true,force:true});}

      const unknowns=[];
      for(const inv of INVARIANTS){
        if(findings.some(f=>f.invariant===inv.id))continue;
        const total=coverage[inv.id].experiments;
        unknowns.push({invariant:inv.id,
          classification:total===0?"UNKNOWN-unsearched":"UNKNOWN-searched-no-counterexample",
          reason:total===0
            ?"Loop did not select this domain within budget and no prior coverage exists."
            :`${total} generated experiments (prior + loop-selected) found no counterexample; absence in searched space is not proof.`,
          searchedSpace:{experiments:total,families:coverage[inv.id].families},
          nextExperiment:`Re-run autonomous loop with larger budget/new seed; loop will re-rank from this coverage map (cheapest: budget ${budget*4}, seed ${seed+1}).`,
          cost:`${budget*4} experiments`,expiry:"any source change"});
      }
      unknowns.push({invariant:"INV-HOLD",classification:"UNKNOWN-host-trust",
        reason:"Capability labels are host-declared; a host mislabelling a destructive tool cannot be detected from inside the runtime.",
        searchedSpace:{experiments:0,families:{}},nextExperiment:"Host-side capability attestation audit.",
        cost:"outside runtime",expiry:"any host change"});
      unknowns.push({invariant:"INV-PARITY",classification:"UNKNOWN-undecidable-subset",
        reason:"C backend covers an integer/bool subset; explicit rejection outside it is documented behaviour, not parity.",
        searchedSpace:{experiments:0,families:{}},nextExperiment:"Widen C subset or keep explicit rejection documented.",
        cost:"backend work",expiry:"any C backend change"});
      unknowns.push({invariant:"ALL",classification:"UNKNOWN-unsearched",
        reason:"Invariant catalogue and experiment families are human-designed; future surfaces and new invariant shapes are unsearched until families are added. Loop selects domain+invariant autonomously, it does not invent invariants.",
        searchedSpace:{experiments:0,families:{}},nextExperiment:"Add generator families/invariant shapes for one unsearched surface, then let loop re-rank.",
        cost:"one family per run",expiry:"any source change"});

      const report={investigator:"jerusalem-autonomous-investigator",
        mode:"autonomous-selection",seed,budget,rounds,
        experimentsRun:spent,invariants:INVARIANTS.map(i=>i.id),
        selectionLog,coverageBefore,coverageAfter:coverage,
        searchedSpace:searched,findings,rejected,unknowns,
        autonomyBound:"Loop selected domain+invariant itself from coverage map with no clues/planted defects; invariant catalogue and families human-designed, so strong autonomous discovery remains UNKNOWN unless a reproducible original-code defect is confirmed here and independently reproduced.",
        verdict:findings.length?"CONFIRMED-FINDINGS":"UNKNOWN-searched-no-counterexample"};
      report.evidenceHash=sha(canonical(report));
      return report;
    }};
}
export function investigateAutonomously(opts){return createAutonomousInvestigator(opts).run();}


// --- Strong-autonomy synthesis layer -------------------------------------
// The loop instantiates and ranks human-authored surface-relation
// pairs from a small metamorphic relation algebra, keeping only pairs
// whose domain is NOT in the human catalogue above, and selects where
// to look round by round with no caller domain/invariant/relation/
// surface/clue/prior-coverage steering accepted. Honest bound: the
// pairs, claim/falsifier text and experiment generators are
// human-designed; the loop contributes instantiation, ranking and
// selection only. It does not discover surfaces or invent relations. A confirmed, shrunk, independently
// reproduced counterexample on original code is a loop discovery; zero
// findings is UNKNOWN-searched-no-counterexample, never proof.
const SYNTH_SURFACES=Object.freeze([
  {surface:"runtime",module:"src/runtime.mjs"},
  {surface:"validator",module:"src/validator.mjs"},
  {surface:"formatter",module:"src/tools.mjs"},
  {surface:"compact-encoding",module:"src/compact.mjs"},
  {surface:"binary-encoding",module:"src/binary.mjs"},
  {surface:"speed-cache",module:"src/physics.mjs"},
  {surface:"session",module:"src/session.mjs"},
  {surface:"selfhost-compiler",module:"src/selfhost.mjs"},
  {surface:"native-runtime",module:"native/jerusalem.c"},
  {surface:"ecosystem-init",module:"src/ecosystem.mjs"},
  {surface:"signed-proof",module:"src/proof.mjs"},
]);
const SYNTH_RELATIONS=Object.freeze([
  {relation:"determinism",surface:"runtime",
   claim:"running the same generated program twice yields identical status, output and proof",
   falsifier:"two runs of one program differ in status, output or proof"},
  {relation:"alpha-rename-invariance",surface:"runtime",
   claim:"renaming a bound variable everywhere preserves status and output",
   falsifier:"a renamed program changes status or output"},
  {relation:"comment-whitespace-invariance",surface:"runtime",
   claim:"inserting full-line comments, blank lines and indentation preserves status and output",
   falsifier:"comments/whitespace change status or output"},
  {relation:"dead-set-invariance",surface:"runtime",
   claim:"inserting an unused SET before REPORT preserves status and output",
   falsifier:"a dead SET changes status or output"},
  {relation:"independent-reorder-invariance",surface:"runtime",
   claim:"swapping two independent SET lines preserves status and output",
   falsifier:"reordering independent SETs changes status or output"},
  {relation:"validator-soundness",surface:"validator",
   claim:"validator PASS implies the runtime does not REPAIR, and validator rejection implies the runtime REPAIRs and never completes",
   falsifier:"a PASS program REPAIRs, or a rejected program completes"},
  {relation:"format-idempotent-semantics",surface:"formatter",
   claim:"formatting is idempotent and preserves status and output",
   falsifier:"format(format(p)) differs from format(p), or formatted p runs differently"},
  {relation:"compact-roundtrip-semantics",surface:"compact-encoding",
   claim:"decode(encode(p)) runs with identical status and output",
   falsifier:"compact round-trip changes status or output"},
  {relation:"binary-roundtrip-semantics",surface:"binary-encoding",
   claim:"decode(encode(p)) is the identical text and runs identically",
   falsifier:"binary round-trip changes text, status or output"},
  {relation:"cache-isolation-equivalence",surface:"speed-cache",
   claim:"a cache hit returns the same answer after the caller mutates the previous result",
   falsifier:"mutating a returned result poisons a later cache hit"},
  {relation:"session-equivalence",surface:"session",
   claim:"running a body in a session equals running header+body+REPORT directly in status and output",
   falsifier:"session and direct runs differ in status or output"},
  {relation:"compiler-parity",surface:"selfhost-compiler",
   claim:"the Jerusalem-written compiler's output runs with identical status class and output to the interpreter",
   falsifier:"compiled and interpreted outcomes differ"},
  {relation:"predict-prefetch-equivalence",surface:"speed-cache",
   claim:"predicting and prefetching the next program never changes its answer versus computing it directly",
   falsifier:"a prefetched answer differs from the direct answer"},
  {relation:"parallel-equivalence",surface:"speed-cache",
   claim:"parallel batch results equal sequential results in order and output",
   falsifier:"a parallel result differs from its sequential result or order"},
  {relation:"signed-proof-tamper",surface:"signed-proof",
   claim:"a signed proof verifies under its pinned key and any single-field tamper or unpinned verification fails",
   falsifier:"a tampered or unpinned signed proof verifies, or the genuine one does not"},
  {relation:"init-scaffold-refusal",surface:"ecosystem-init",
   claim:"project init scaffolds a runnable program once and refuses a second init into the non-empty directory without mutation",
   falsifier:"second init succeeds or mutates the scaffold, or the scaffold does not run"},
  {relation:"native-parity",surface:"native-runtime",
   claim:"the native executable (no Node) agrees with the interpreter on status and output for generated programs",
   falsifier:"native and interpreted outcomes differ"},
].map(Object.freeze));

export function synthesizeInvariants({seed=1}={}){
  if(typeof seed!=="number"||!Number.isFinite(seed))
    throw new Error("synthesizeInvariants: seed must be a finite number");
  const catalogueDomains=new Set(INVARIANTS.map(i=>i.domain));
  const catalogueIds=new Set(INVARIANTS.map(i=>i.id));
  const r=rng((seed^0x51ab3)>>>0);
  const invented=[];
  for(const rel of SYNTH_RELATIONS){
    const surf=SYNTH_SURFACES.find(s=>s.surface===rel.surface);
    const domain=`synth-${rel.surface}-${rel.relation}`;
    if(catalogueDomains.has(domain))continue;
    const id="INV-SYN-"+sha(domain).slice(0,8).toUpperCase();
    if(catalogueIds.has(id))continue;
    invented.push(Object.freeze({
      id,domain,surface:rel.surface,module:surf.module,
      relation:rel.relation,inventedByLoop:true,
      statement:`For generated programs over the ${HEADS.length}-head grammar, ${rel.claim} (surface ${rel.surface}, ${surf.module}).`,
      falsifier:`A generated program where ${rel.falsifier}.`,
      novelty:1,tiebreak:r()}));
  }
  return Object.freeze(invented);
}

function genSynthProgram(r){
  const a=int(r,-20,50),b=int(r,1,30),c=int(r,2,12);
  const op=pick(r,["+","-","*"]);
  const family=pick(r,["arith","loop","when","fn","list","record","string",
    "nested","while","bool","float","builtin","mutate","capture","module",
    "json","unicode","big","modneg","sortjoin","pow","edge-invalid",
    "nested-data","string-edge","shadow","proto-field","recursion"]);
  let body;
  switch(family){
    case "loop":body=`SET [x = 0]\nLOOP [i from 1 to ${c}]\nSET [x = x + i * ${int(r,1,5)}]\nEND\nPRINT [x]`;break;
    case "when":body=`SET [x = ${a}]\nWHEN [x ${pick(r,["<",">","==","!="])} ${b}]\nPRINT [x + ${c}]\nELSE\nPRINT [x - ${c}]\nEND`;break;
    case "fn":body=`FN [f n]\nRETURN [n * ${c} + ${b}]\nEND\nSET [x = f(${a})]\nPRINT [x]`;break;
    case "list":body=`LIST [xs = ${a}, ${b}, ${c}]\nSET [x = sum(xs) + len(xs)]\nPRINT [x]`;break;
    case "record":body=`RECORD [rec = v: ${a}, w: ${b}]\nSET [x = getf(rec, "v") + getf(rec, "w")]\nPRINT [x]`;break;
    case "string":body=`SET [x = upper("ab${c}")]\nPRINT [x]\nPRINT [tlen(x)]`;break;
    case "nested":body=`SET [x = 0]\nLOOP [i from 1 to ${int(r,2,6)}]\nLOOP [j from 1 to ${int(r,2,6)}]\nSET [x = x + i * j]\nEND\nEND\nPRINT [x]`;break;
    case "while":body=`SET [x = ${int(r,1,9)}]\nLOOP [while x < ${int(r,50,500)}]\nSET [x = x * 2 + 1]\nEND\nPRINT [x]`;break;
    case "bool":body=`SET [x = ${a}]\nPRINT [x ${pick(r,["<",">","=="])} ${b} && ${c} > 1]`;break;
    case "float":body=`SET [x = ${a} / ${c}]\nPRINT [x]\nPRINT [floor(x)]`;break;
    case "builtin":body=`SET [x = max(abs(${a}), min(${b}, ${c}))]\nPRINT [x]`;break;
    case "mutate":body=`LIST [xs = ${a}, ${b}, ${c}]\nPUSH [xs, ${a+b}]\nSETAT [xs, 0, ${c}]\nSET [x = sum(xs)]\nPRINT [x]\nPRINT [xs]`;break;
    case "capture":body=`FN [outer n]\nSET [x = n + ${c}]\nFN [inner]\nRETURN [x]\nEND\nRETURN [inner()]\nEND\nPRINT [outer(${int(r,1,9)})]`;break;
    case "module":body=`MODULE [m]\nFN [f n]\nRETURN [n * ${c}]\nEND\nEND\nSET [x = m.f(${b})]\nPRINT [x]`;break;
    case "json":body=`LIST [xs = ${a}, ${b}]\nSET [x = tojson(xs)]\nPRINT [x]\nPRINT [len(fromjson(x))]`;break;
    case "unicode":body=`SET [x = upper("ßé${c}")]\nPRINT [x]\nPRINT [tlen(x)]`;break;
    case "big":body=`SET [x = ${int(r,100000,999999)} * ${int(r,1000,9999)}]\nPRINT [x]`;break;
    case "modneg":body=`SET [x = ${a} % ${c}]\nPRINT [x]\nPRINT [x / ${c}]`;break;
    case "sortjoin":body=`LIST [xs = ${c}, ${a}, ${b}]\nSET [x = sort(xs)]\nPRINT [x]\nPRINT [join(reverse(split("a,b,c", ",")), "-")]`;break;
    case "pow":body=`SET [x = pow(${c}, 3) + sqrt(${b*b})]\nPRINT [x]`;break;
    case "edge-invalid":body=pick(r,[
      `SET [x = ${a} / 0]\nPRINT [x]`,
      `LIST [xs = 1, 2]\nPRINT [get(xs, ${int(r,5,50)})]`,
      `PRINT [sqrt(-${c})]`,
      `PRINT [missing${int(r,1,999)}]`,
      `SET [x = avg([])]\nPRINT [x]`,
      `PRINT [join([1, 2], "-")]`]);break;
    case "nested-data":body=`LIST [xs = ${a}, ${b}]\nRECORD [rec = v: xs, w: ${c}]\nSET [x = getf(rec, "v")]\nPRINT [x]\nPRINT [rec]`;break;
    case "string-edge":body=pick(r,[
      `SET [x = substr("abcdef", ${int(r,-3,2)}, ${int(r,2,9)})]\nPRINT [x]`,
      `SET [x = split("a,,b,", ",")]\nPRINT [x]\nPRINT [len(x)]`,
      `SET [x = chr(${int(r,65,200)})]\nPRINT [x]\nPRINT [codeat(x, 0)]`,
      `SET [x = trim("  ab ${c}  ")]\nPRINT [x]`]);break;
    case "shadow":body=`FN [abs n]\nRETURN [n + 100]\nEND\nSET [x = abs(-${c})]\nPRINT [x]`;break;
    case "proto-field":body=pick(r,[
      `RECORD [rec = v: ${a}]\nPRINT [getf(rec, "constructor")]`,
      `RECORD [rec = v: ${a}]\nPRINT [rec.v]`,
      `RECORD [rec = v: ${a}]\nSETF [rec, "w", ${b}]\nPRINT [rec]`]);break;
    case "recursion":body=`FN [fib n]\nWHEN [n < 2]\nRETURN [n]\nEND\nRETURN [fib(n - 1) + fib(n - 2)]\nEND\nSET [x = fib(${int(r,5,12)})]\nPRINT [x]`;break;
    default:body=`SET [x = ${a} ${op} ${b}]\nSET [y = x ${op} ${c}]\nPRINT [y]`;
  }
  return{family,body,program:wrap(body)};
}
const sameOutcome=(a,b)=>(a.status==="DONE")===(b.status==="DONE")&&
  (a.status!=="DONE"||JSON.stringify(a.output)===JSON.stringify(b.output));
const exactOutcome=(a,b)=>a.status===b.status&&
  JSON.stringify(a.output)===JSON.stringify(b.output);

async function synthExperiment(inv,r,ctx,override=null){
  const gen=override?{family:"override",body:null,program:override}
    :genSynthProgram(r);
  const program=gen.program;
  const base=await interpOutcome(program);
  const done=(agree,detail)=>({family:`synth-${inv.relation}-${gen.family}`,
    program,agree,detail,vacuous:!!detail?.vacuous});
  try{
    switch(inv.relation){
      case "determinism":{
        const r1=await createRuntime({tools:{}}).run(program);
        const r2=await createRuntime({tools:{}}).run(program);
        return done(r1.status===r2.status&&
          JSON.stringify(normOut(r1.output))===JSON.stringify(normOut(r2.output))&&
          r1.proof===r2.proof,{proof1:r1.proof,proof2:r2.proof});}
      case "alpha-rename-invariance":{
        const renamed=program.split(/("[^"]*")/).map((part,i)=>i%2?part
          :part.replace(/\bx\b/g,"zxq").replace(/\by\b/g,"zxr")).join("");
        return done(exactOutcome(base,await interpOutcome(renamed)),
          {transformed:renamed});}
      case "comment-whitespace-invariance":{
        const lines=program.split("\n");
        const t=lines.flatMap((l,i)=>i===0?[l]:["",`# synth comment ${i}`,"  "+l]).join("\n");
        return done(exactOutcome(base,await interpOutcome(t)),{transformed:t});}
      case "dead-set-invariance":{
        const t=program.replace(/\nREPORT/,"\nSET [unusedzz = 123]\nREPORT");
        return done(exactOutcome(base,await interpOutcome(t)),{transformed:t});}
      case "independent-reorder-invariance":{
        let p=program;
        if(!override){const a=int(r,-20,50),b=int(r,1,30),c=int(r,2,12);
          p=wrap(`SET [x = ${a} + ${c}]\nSET [y = ${b} * ${c}]\nPRINT [x + y]`);}
        const lines=p.split("\n");
        const idx=lines.map((l,i)=>/^SET \[/.test(l)?i:-1).filter(i=>i>=0);
        if(idx.length<2)return done(true,{note:"no two SET lines",vacuous:true});
        const t=[...lines];[t[idx[0]],t[idx[1]]]=[t[idx[1]],t[idx[0]]];
        const a1=await interpOutcome(p),a2=await interpOutcome(t.join("\n"));
        return{family:`synth-${inv.relation}-reorder`,program:p,
          agree:exactOutcome(a1,a2),detail:{transformed:t.join("\n")}};}
      case "validator-soundness":{
        let p=program;
        if(!override&&r()<0.5){
          const kind=pick(r,["no-asl","unknown-head","missing-end","act-held","dup-report"]);
          if(kind==="no-asl")p=program.split("\n").slice(1).join("\n");
          else if(kind==="unknown-head")p=program.replace("PRINT","ZZZZ");
          else if(kind==="missing-end")p=program.replace(/\nEND/,"");
          else if(kind==="act-held")p=program.replace(/\nREPORT/,
            "\nACT [helper: delete]\nREPORT");
          else p=program+"\nREPORT [ledger, proof]";
        }
        const v=validate(p);
        const out=await interpOutcome(p);
        const agree=v.verdict==="PASS"?out.status!=="REPAIR"
          :out.status==="REPAIR";
        return{family:`synth-${inv.relation}-mutant`,program:p,agree,
          detail:{verdict:v.verdict,reason:v.reason??null,status:out.status}};}
      case "format-idempotent-semantics":{
        let f1,f2;
        try{f1=formatProgram(program);f2=formatProgram(f1);}
        catch(e){return done(base.status==="REPAIR",
          {formatError:String(e.message||e),status:base.status});}
        const out=await interpOutcome(f1);
        return done(f1===f2&&exactOutcome(base,out),
          {idempotent:f1===f2,transformed:f1});}
      case "compact-roundtrip-semantics":{
        let t;
        try{t=decodeCompact(encodeCompact(program));}
        catch(e){return done(base.status==="REPAIR",
          {compactError:String(e.message||e),status:base.status});}
        return done(exactOutcome(base,await interpOutcome(t)),
          {textIdentical:t===program,transformed:t});}
      case "binary-roundtrip-semantics":{
        let t;
        try{t=decodeBinary(encodeBinary(program));}
        catch(e){return done(base.status==="REPAIR",
          {binaryError:String(e.message||e),status:base.status});}
        return done(t===program&&exactOutcome(base,await interpOutcome(t)),
          {textIdentical:t===program});}
      case "cache-isolation-equivalence":{
        if(base.status!=="DONE")return done(true,{note:"not cacheable shape",vacuous:true});
        const physics=createSpeedPhysics({maxEntries:8});
        const first=physics.run(program);
        const pristine=JSON.stringify({output:first.output,vars:first.vars});
        first.output.push("POISON");
        for(const k of Object.keys(first.vars))first.vars[k]="POISON";
        const second=physics.run(program);
        return done(JSON.stringify({output:second.output,vars:second.vars})===pristine,
          {cache:second.cache});}
      case "session-equivalence":{
        const body=gen.body??program.split("\n")
          .filter(l=>!/^(ASL|GOAL|HOLD|REPORT)\b/.test(l.trim())).join("\n");
        const s=await createSession({}).run(body);
        return done(exactOutcome(base,
          {status:s.status,output:normOut(s.output)}),{sessionStatus:s.status});}
      case "compiler-parity":{
        let out;
        try{out={status:"DONE",output:normOut(await runWithSelfhost(program))};}
        catch(e){out={status:"FAIL",output:[],reason:String(e.message||e)};}
        return done(sameOutcome(base,out),{compiled:out});}
      case "predict-prefetch-equivalence":{
        if(base.status!=="DONE")return done(true,{note:"not cacheable shape",vacuous:true});
        let other=genSynthProgram(r).program;
        if((await interpOutcome(other)).status!=="DONE")other=program;
        const physics=createSpeedPhysics({maxEntries:8});
        physics.run(program);physics.run(other);physics.run(program);
        physics.prefetchNext(program);
        const got=physics.run(other);
        const direct=createSpeedPhysics({maxEntries:8}).run(other);
        return done(JSON.stringify(got.output)===JSON.stringify(direct.output),
          {cache:got.cache});}
      case "parallel-equivalence":{
        if(base.status!=="DONE")return done(true,{note:"not cacheable shape",vacuous:true});
        let other=genSynthProgram(r).program;
        if((await interpOutcome(other)).status!=="DONE")other=program;
        const texts=[program,other,program];
        const engine=createSpeedEngine({workers:2});
        try{
          const par=await engine.runManyParallel(texts);
          const seq=texts.map(t=>createSpeedPhysics({maxEntries:8}).run(t));
          return done(par.every((p,i)=>p.index===i&&
            JSON.stringify(p.output)===JSON.stringify(seq[i].output)),
            {outputs:par.map(p=>p.output)});
        }finally{await engine.close?.();}}
      case "signed-proof-tamper":{
        const res=await createRuntime({tools:{}}).run(program);
        if(!res.proof)return done(true,{note:"no proof",vacuous:true});
        const identity=createIdentity();
        const bundle=signProof({proof:res.proof,program,status:res.status},identity);
        const genuine=verifySignedProof(bundle,{publicKey:identity.publicKey});
        const tampered=verifySignedProof({...bundle,status:"DONE-X"},
          {publicKey:identity.publicKey});
        const unpinned=verifySignedProof(bundle,{});
        return done(genuine&&!tampered&&!unpinned,
          {genuine,tampered,unpinned});}
      case "init-scaffold-refusal":{
        const dir=path.join(ctx.dir,"proj"+int(r,1,1000000000));
        const first=initProject(dir,{name:"synth-proj"});
        const main=fs.readFileSync(path.join(dir,"main.jerusalem"),"utf8");
        const out=await interpOutcome(main);
        let refused=false;
        try{initProject(dir,{name:"synth-proj"});}catch{refused=true;}
        const after=fs.readFileSync(path.join(dir,"main.jerusalem"),"utf8");
        return done(out.status==="DONE"&&refused&&after===main,
          {files:first.files,status:out.status,refused});}
      case "native-parity":{
        if(!ctx.useNative)return done(true,{note:"native disabled by caller option",vacuous:true});
        if(!ctx.nativeBin){
          ctx.nativeBin=path.join(ctx.dir,"jerusalem-native-synth");
          await buildNativeRuntime(ctx.nativeBin,{force:true});
        }
        const file=path.join(ctx.dir,"synth-prog.jerusalem");
        fs.writeFileSync(file,program);
        const res=await new Promise(resolve=>{
          execFile(ctx.nativeBin,["--run",file],{timeout:10000},
            (err,stdout)=>resolve({err,stdout:String(stdout||"")}));
        });
        const status=(res.stdout.match(/^STATUS: (\S+)/m)||[])[1]??"FAIL";
        const output=[...res.stdout.matchAll(/^PRINT: (.*)$/gm)].map(m=>m[1]);
        // Native PRINT mimics the JS CLI console.log rendering
        // (util.inspect for values, strings as-is, -0 preserved).
        const raw=await createRuntime({tools:{}}).run(program);
        const shown={status:raw.status,
          output:(raw.output??[]).map(v=>typeof v==="string"?v:inspect(v))};
        return done(sameOutcome(shown,{status,output}),
          {native:{status,output},shown});}
      default:return done(false,{error:"unknown relation "+inv.relation});
    }
  }catch(e){
    return done(false,{error:String(e.message||e)});
  }
}

export function createStrongAutonomousInvestigator(opts={}){
  const{budget=140,seed=1,rounds=34,useNative=true}=opts;
  for(const k of["domain","invariant","relation","surface","clue","priorCoverage","target","hint"])
    if(opts[k]!==undefined)
      throw new Error("strong autonomous investigator invents and selects its own invariant+domain; clues are not accepted");
  if(!Number.isInteger(budget)||budget<10)throw new Error("budget must be an integer >= 10");
  if(!Number.isInteger(rounds)||rounds<1)throw new Error("rounds must be an integer >= 1");
  return{
    async run(){
      const invented=synthesizeInvariants({seed})
        .filter(inv=>useNative||inv.relation!=="native-parity");
      const coverage={};
      for(const inv of invented)
        coverage[inv.id]={invariant:inv.id,domain:inv.domain,experiments:0,
          families:{},findings:0};
      const coverageBefore=JSON.parse(JSON.stringify(coverage));
      const r=rng(seed);
      const dir=fs.mkdtempSync(path.join(os.tmpdir(),"jerusalem-strong-"));
      const ctx={dir,useNative,nativeBin:null};
      const findings=[],rejected=[],searched={},selectionLog=[];
      let spent=0,vacuous=0;
      try{
        for(let round=0;round<rounds&&spent<budget;round++){
          const total=Object.values(coverage)
            .reduce((a,e)=>a+e.experiments,0);
          const ranked=invented.map(inv=>{
            const e=coverage[inv.id];
            const families=Object.keys(e.families).length;
            const score=inv.novelty
              +2*Math.sqrt(Math.log(total+2)/(e.experiments+1))
              +(families===0?1:1/(1+families))
              +0.5*Math.min(e.findings,3)+inv.tiebreak*1e-9;
            return{inv,score,experimentsBefore:e.experiments,
              familiesBefore:families,findingsBefore:e.findings};
          }).sort((a,b)=>b.score-a.score);
          const{inv,score}=ranked[0];
          const chunk=Math.min(budget-spent,
            Math.ceil((budget-spent)/(rounds-round)));
          let roundFindings=0;
          for(let i=0;i<chunk;i++,spent++){
            const ex=await synthExperiment(inv,r,ctx);
            if(ex.vacuous){vacuous++;continue;}
            searched[inv.id]??={experiments:0,families:{}};
            searched[inv.id].experiments++;
            searched[inv.id].families[ex.family]=
              (searched[inv.id].families[ex.family]??0)+1;
            coverage[inv.id].experiments++;
            coverage[inv.id].families[ex.family]=
              (coverage[inv.id].families[ex.family]??0)+1;
            if(!ex.agree){
              const pred=async p=>!(await synthExperiment(inv,rng(7),ctx,p)).agree;
              const shrunk=await shrink(ex.program,pred,24);
              const again1=await synthExperiment(inv,rng(7),ctx,shrunk.program);
              const again2=await synthExperiment(inv,rng(7),ctx,shrunk.program);
              const confirmed=!again1.agree&&!again2.agree;
              const finding={invariant:inv.id,domain:inv.domain,
                relation:inv.relation,surface:inv.surface,
                inventedByLoop:true,selectedByLoop:true,round,
                family:ex.family,
                classification:confirmed?"CONFIRMED":"REJECTED",
                program:shrunk.program,shrinkSteps:shrunk.shrinkSteps,
                detail:again1.detail};
              if(confirmed){
                if(!findings.some(f=>f.invariant===inv.id&&
                    f.program===shrunk.program))findings.push(finding);
                coverage[inv.id].findings++;roundFindings++;}
              else rejected.push(finding);
            }
          }
          selectionLog.push({round,invariant:inv.id,domain:inv.domain,
            relation:inv.relation,surface:inv.surface,score,
            reason:"loop-instantiated invariant selected by novelty+coverage UCB",
            experimentsBefore:ranked[0].experimentsBefore,
            familiesBefore:ranked[0].familiesBefore,
            findingsBefore:ranked[0].findingsBefore,
            experimentsRun:chunk,findings:roundFindings,
            runnerUp:ranked[1]?.inv.id??null});
        }
      }finally{fs.rmSync(dir,{recursive:true,force:true});}
      const unknowns=[];
      for(const inv of invented){
        if(findings.some(f=>f.invariant===inv.id))continue;
        const total=coverage[inv.id].experiments;
        unknowns.push({invariant:inv.id,domain:inv.domain,
          classification:total===0?"UNKNOWN-unsearched"
            :"UNKNOWN-searched-no-counterexample",
          reason:total===0
            ?"Loop invented this invariant but did not select it within budget."
            :`${total} generated experiments against this loop-instantiated invariant found no counterexample; absence in searched space is not proof.`,
          searchedSpace:{experiments:total,families:coverage[inv.id].families},
          nextExperiment:`Re-run strong loop with larger budget/new seed (cheapest: budget ${budget*4}, seed ${seed+1}); loop re-ranks invented invariants from this coverage.`,
          cost:`${budget*4} experiments`,expiry:"any source change"});
      }
      unknowns.push({invariant:"ALL",classification:"UNKNOWN-unsearched",
        reason:"Relation algebra and program generators are human-designed; relations/surfaces outside the algebra are unsearched. Loop invents invariant instances and selects domains, it does not invent new relation kinds.",
        searchedSpace:{experiments:0,families:{}},
        nextExperiment:"Widen the relation algebra by one relation kind, then let the loop re-synthesize and re-rank.",
        cost:"one relation kind per run",expiry:"any source change"});
      unknowns.push({invariant:"INV-HOLD",classification:"UNKNOWN-host-trust",
        reason:"Capability labels are host-declared; a host mislabelling a destructive tool cannot be detected from inside the runtime.",
        searchedSpace:{experiments:0,families:{}},
        nextExperiment:"Host-side capability attestation audit.",
        cost:"outside runtime",expiry:"any host change"});
      const report={investigator:"jerusalem-strong-autonomous-investigator",
        mode:"strong-autonomous-synthesis",seed,budget,rounds,
        experimentsRun:spent,vacuousExperiments:vacuous,
        inventedInvariants:invented.map(({tiebreak,...rest})=>rest),
        selectionLog,coverageBefore,coverageAfter:coverage,
        searchedSpace:searched,findings,rejected,unknowns,
        autonomyBound:"Loop instantiated and ranked human-authored surface-relation pairs (domains outside the human catalogue) and selected domains itself with no clues/planted defects; pairs, relation algebra and generators human-designed. Strong autonomous discovery is established only for a CONFIRMED finding here that an independent refuter reproduces on original code; otherwise UNKNOWN.",
        verdict:findings.length?"CONFIRMED-FINDINGS"
          :"UNKNOWN-searched-no-counterexample"};
      report.evidenceHash=sha(canonical(report));
      return report;
    }};
}
export function investigateStrongly(opts){
  return createStrongAutonomousInvestigator(opts).run();
}

// Reproducer entry: re-run one synthesized-invariant finding clean
// (same relation experiment, shrunk program as override), so a
// separate organ can verify a Finder claim instead of trusting it.
export async function reproduceInvariantFinding(finding){
  const inv=synthesizeInvariants({seed:1})
    .find(i=>i.id===finding?.invariant);
  if(!inv||typeof finding?.program!=="string")
    return{reproduced:false,reason:"unknown invariant or missing program"};
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"jerusalem-repro-"));
  try{
    const ctx={dir,useNative:inv.relation==="native-parity",nativeBin:null};
    const a=await synthExperiment(inv,rng(7),ctx,finding.program);
    const b=await synthExperiment(inv,rng(7),ctx,finding.program);
    return{reproduced:!a.agree&&!b.agree&&!a.vacuous&&!b.vacuous,
      detail:a.detail};
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
