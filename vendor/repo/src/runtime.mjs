import {createHash} from "node:crypto";
import {validate,stem,splitWords} from "./validator.mjs";
import {parse} from "./parser.mjs";
import fs from "node:fs";import path from "node:path";
import {BUILTINS} from "./builtins.mjs";
import {fileURLToPath} from "node:url";
const STD_DIR=path.join(path.dirname(fileURLToPath(import.meta.url)),"..","std");
import {evalExpr,evalExprSync,resolveCallee} from "./expr.mjs";
// Jerusalem deterministic reference runtime: agent lines + programming core
// (SET/WHEN/ELSE/LOOP/FN/RETURN/PRINT) + JEPA verbs. Only registered tools
// can run; the language itself has no hands. Hash-chained trace proof.
const sha=s=>createHash("sha256").update(s).digest("hex");
// A1/A3: canonical display/trace form. FN values never stringify to
// host source; circular lists/records never kill the run in trace
// recording (the trace layer is not the semantics).
export function displayValue(v){
  if(typeof v==="function")return "<function>";
  if(v!==null&&typeof v==="object"){
    const seen=new Set();
    try{return JSON.stringify(v,(k,x)=>{
      if(typeof x==="function")return "<function>";
      if(x!==null&&typeof x==="object"){
        if(seen.has(x))return "<circular>";seen.add(x);}
      return x;});}
    catch{return "<unserializable>";}
  }
  return String(v);
}
const traceJson=v=>displayValue(v);
// A9: import containment on real paths, so a symlink inside
// importDir cannot escape it. Returns the real file path, or null
// when no entry exists in importDir (std fallback may apply).
function importFile(importDir,name){
  if(!importDir)return null;
  const candidate=path.join(importDir,`${name}.jerusalem`);
  try{fs.lstatSync(candidate);}catch{return null;}
  let real,root;
  try{real=fs.realpathSync(candidate);root=fs.realpathSync(importDir);}
  catch{throw new Error(`import not found ${name}`);}
  if(real!==root&&!real.startsWith(root+path.sep))
    throw new Error("import escapes importDir");
  if(!fs.statSync(real).isFile())throw new Error(`import not found ${name}`);
  return real;
}
// A13: cap options validated; NaN/Infinity/string must never
// silently disable or invert a safety cap.
function capOption(value,label){
  if(typeof value!=="number"||!Number.isFinite(value)||value<0)
    throw new Error(`createRuntime: ${label} must be a finite non-negative number, got ${typeof value==="string"?JSON.stringify(value):String(value)}`);
  return value;
}
// EXAM-005 G-10: capability labels are a closed canonical set. Empty,
// malformed, compound, or unknown labels are not a classification.
export const CANONICAL_CAPABILITIES=Object.freeze(
  ["compute","read","write","delete","spend","send","delegate","reveal"]);
const CANONICAL=new Set(CANONICAL_CAPABILITIES);
export function validateCapabilities(capabilities){
  if(!Array.isArray(capabilities)||capabilities.length===0||
     capabilities.some(c=>typeof c!=="string"||!CANONICAL.has(c)))
    return null;
  return [...new Set(capabilities)];
}
export function verifyTrace(trace,proof=null){
  // EXAM-001 F-05: empty/truncated traces must not verify. With a proof,
  // the last hash must equal it; without one, only a complete trace
  // (ending REPORT/STOP) verifies, so truncation is detected either way.
  if(!Array.isArray(trace)||trace.length===0)return false;
  let prev="GENESIS";
  for(const [i,e] of trace.entries()){
    if(!e||e.i!==i||e.prev!==prev)return false;
    if(e.hash!==sha(`${prev}|${i}|${e.head}|${e.frame}|${e.result??""}`))return false;
    prev=e.hash;
  }
  if(proof!==null&&proof!==undefined)return prev===proof;
  const lastHead=trace[trace.length-1].head;
  return lastHead==="REPORT"||lastHead==="STOP";
}
class Env{
  constructor(parent=null){this.vars=new Map();this.parent=parent;}
  // Single namespace: builtins are initial bindings, shadowed by any
  // user FN/SET/LIST/RECORD/MODULE/param of the same name (later
  // definition wins). Lookup never falls through to host globals.
  has(k){return this.vars.has(k)||(this.parent?.has(k)??Object.hasOwn(BUILTINS,k));}
  get(k){if(this.vars.has(k))return this.vars.get(k);
    if(this.parent)return this.parent.get(k);
    return Object.hasOwn(BUILTINS,k)?BUILTINS[k]:undefined;}
  set(k,v){this.vars.set(k,v);}
}
const isPlainObject=v=>v!==null&&typeof v==="object"&&!Array.isArray(v)&&
  (Object.getPrototypeOf(v)===Object.prototype||Object.getPrototypeOf(v)===null);
function validateMemory(memory,label){
  if(!isPlainObject(memory))throw new Error(`${label}: memory must be a plain object`);
  for(const[k,v]of Object.entries(memory))
    if(!["string","number","boolean"].includes(typeof v)&&v!==null)
      throw new Error(`${label}: memory.${k} must be a string, number, boolean, or null`);
  return Object.entries(memory);
}
function validateSnapshot(snap){
  if(!isPlainObject(snap))throw new Error("restore: snapshot must be a plain object");
  const memory=validateMemory(snap.memory??{},"restore");
  const links=snap.links??{};
  if(!isPlainObject(links))throw new Error("restore: links must be a plain object");
  const linkEntries=Object.entries(links).map(([k,arr])=>{
    if(!Array.isArray(arr)||arr.some(x=>typeof x!=="string"))
      throw new Error(`restore: links.${k} must be an array of strings`);
    return[k,[...arr]];});
  return{memory,links:linkEntries};
}
export function createRuntime({tools={},delegates={},memory={},timeoutMs=5000,
  jepa=null,maxSteps=1000000,traceMode="full",importDir=null}={}){
  // A12: unknown trace modes are rejected, never silently full.
  if(!["full","summary","none"].includes(traceMode))
    throw new Error(`createRuntime: traceMode must be "full", "summary", or "none", got ${JSON.stringify(traceMode)}`);
  capOption(timeoutMs,"timeoutMs");capOption(maxSteps,"maxSteps");
  if(importDir!==null&&typeof importDir!=="string")
    throw new Error("createRuntime: importDir must be a string or null");
  const snapReg=reg=>new Map(Object.entries(reg||{}).map(([k,e])=>[k,
    {run:typeof e==="function"?e:e?.run,
     capabilities:Array.isArray(e?.capabilities)?Object.freeze([...e.capabilities]):e?.capabilities}]));
  const toolReg=snapReg(tools),delegateReg=snapReg(delegates);
  const mem=new Map(validateMemory(memory,"createRuntime"));
  const links=new Map();
  const link=(a,b)=>{
    for(const [x,y] of [[a,b],[b,a]]){
      if(!links.has(x))links.set(x,new Set());
      links.get(x).add(y);
    }
    if(mem.has(a))mem.set(b,mem.get(a)); else if(mem.has(b))mem.set(a,mem.get(b));
  };
  const remember=(k,v)=>{
    const seen=new Set([k]),queue=[k];
    while(queue.length){const cur=queue.pop();mem.set(cur,v);
      for(const other of links.get(cur)||[])if(!seen.has(other)){seen.add(other);queue.push(other);}}
  };
  const splitTop=s=>{const out=[];let depth=0,cur="",quote=null;
    for(const c of s){
      if(quote){cur+=c;if(c===quote)quote=null;continue;}
      if(c==='"'||c==="'"){quote=c;cur+=c;continue;}
      if(c==="(")depth++;if(c===")")depth--;
      if(c===","&&depth===0){out.push(cur.trim());cur="";continue;}
      cur+=c;}
    out.push(cur.trim());return out;};
  async function runInner(text){
    const v=validate(text);
    if(v.verdict!=="PASS")return {status:"REPAIR",reason:v.reason,trace:[],proof:null,results:[],output:[],steps:0,vars:{},memory:{},traceValid:false};
    let L=v.ast.lines;
    try{
      const expand=(lines,seen)=>{
        const out=[];
        for(const l of lines){
          if(l.head!=="IMPORT"){out.push(l);continue;}
          const name=l.frame.trim();
          if(!/^[a-z][a-z0-9_-]*$/.test(name))
            throw new Error("IMPORT needs [module-name]");
          if(seen.has(name))throw new Error(`import cycle ${name}`);
          let file=importFile(importDir,name);
          if(!file){
            const stdFile=path.join(STD_DIR,`${name}.jerusalem`);
            if(fs.existsSync(stdFile))file=stdFile;
            else throw new Error(`import not found ${name}`);
          }
          const imported=parse(fs.readFileSync(file,"utf8")).lines;
          // Declaration-only imports (exam finding B): outside FN/MODULE
          // bodies an import may only declare. PRINT/SET/etc detained.
          let depth=0;
          for(const il of imported){
            if(["ACT","DELEGATE","ASK"].includes(il.head))
              throw new Error(`import ${name} cannot act: ${il.head} detained`);
            if(depth===0&&!["ASL","GOAL","HOLD","SHK","TNQ","JSD","MODULE","FN","IMPORT","END"].includes(il.head))
              throw new Error(`import ${name} is declaration-only: ${il.head} detained`);
            if(["MODULE","FN","WHEN","LOOP"].includes(il.head))depth++;
            if(il.head==="END")depth=Math.max(0,depth-1);
          }
          out.push(...expand(imported,new Set([...seen,name])));
        }
        return out;
      };
      L=expand(L,new Set());
      // Imported lines pass the same gate as the main program
      // (codegen validates the expanded text; match it here).
      const expandedText=L.map(l=>`${l.head}${l.operator?" "+l.operator:""}${l.depth?" @"+l.depth:""}${l.frame?` [${l.frame}]`:""}`).join("\n");
      const ev2=validate(expandedText);
      if(ev2.verdict!=="PASS")throw new Error("gate blocked: "+ev2.reason);
    }catch(e){return {status:"FAIL",reason:e.message,trace:[],proof:null,results:[],output:[],steps:0,vars:{},memory:{},traceValid:false};}

    const trace=[],results=[],output=[];
    let prev="GENESIS",last=null,status="DONE",reason=null,steps=0;
    const contextLines=[];let lastEnergy=null,costBudget=null,targetSpec=null;
    // block matching
    const match=new Map(),elseOf=new Map(),stack=[];
    L.forEach((l,i)=>{
      if(["WHEN","LOOP","FN","MODULE"].includes(l.head))stack.push(i);
      else if(l.head==="ELSE")elseOf.set(stack[stack.length-1],i);
      else if(l.head==="END"){const open=stack.pop();match.set(open,i);match.set(i,open);
      if(elseOf.has(open))match.set(elseOf.get(open),i);}
    });
    const candidate=spec=>{const m=spec.trim().match(/^([A-Z]+)\s+(.+)$/);
      if(!m)throw new Error(`candidate needs HEAD words form: ${spec}`);
      return `${m[1]} [${m[2]}]`;};
    const needJepa=()=>{if(!jepa)throw new Error("JEPA verbs need a trained JEPA injected into runtime");};
    const record=(l,result)=>{
      if(traceMode==="none")return;
      if(traceMode==="summary"&&["SET","WHEN","ELSE","LOOP","END","PRINT"].includes(l.head))return;
      const e={i:trace.length,head:l.head,frame:l.frame,result:result??null,prev};
      e.hash=sha(`${prev}|${e.i}|${e.head}|${e.frame}|${e.result??""}`);
      trace.push(e);prev=e.hash;
    };
    const globalEnv=new Env();
    async function invoke(callee,args,name,callerEnv){
      const fn=callee?.__jerusalem;
      if(fn){
        if(args.length!==fn.params.length)
          throw new Error(`${name} expects ${fn.params.length} args, got ${args.length}`);
        // Lexical capture: a nested FN reads its defining environment;
        // SET writes the callee frame, so writes do not leak outward.
        const env=new Env(fn.closure||globalEnv);
        fn.params.forEach((p,i)=>env.set(p,args[i]));
        const sig=await execRange(fn.start+1,fn.end,env,null);
        if(sig?.halt)throw Object.assign(new Error(reason||"halt"),{__halt:true});
        return sig?.returnValue??null;
      }
      if(typeof callee==="function"){
        if(args.length!==callee.length)
          throw new Error(`${name} expects ${callee.length} args, got ${args.length}`);
        return callee(...args);
      }
      throw new Error(`not callable: ${name}`);
    }
    const ev=async(expr,env)=>{try{return evalExprSync(expr,env,
        (callee,args,name)=>{
          if(typeof callee!=="function")throw new Error(`not callable: ${name}`);
          if(args.length!==callee.length)
            throw new Error(`${name} expects ${callee.length} args, got ${args.length}`);
          return callee(...args);},
        node=>resolveCallee(node,env));}
      catch(e){if(e.message==="__needs_async__")
        return evalExpr(expr,env,(callee,args,name)=>invoke(callee,args,name,env),node=>resolveCallee(node,env));throw e;}};
    // returns signal {halt} or {returnValue} or null
    async function execRange(start,end,env,moduleObj=null){
      const loopState=new Map();
      let pc=start;
      while(pc<end){
        if(++steps>maxSteps)throw new Error(`step cap ${maxSteps} exceeded (infinite loop?)`);
        const l=L[pc];
        if(traceMode!=="summary"&&traceMode!=="none"&&
           !["CONTEXT","TARGET","PREDICT","ENERGY","ROLLOUT","COST"].includes(l.head)){
          contextLines.push(`${l.head} [${l.frame}]`);
          if(contextLines.length>64)contextLines.splice(0,32);}
        try{
          if(l.head==="MODULE"){
            // Executable declaration block: the module object is bound
            // first, then the body runs (FN definitions, optionally
            // conditional). A later MODULE of the same name replaces
            // the whole object; duplicate FN inside: later wins.
            const mod=l.frame.trim(),end=match.get(pc);
            const obj={};env.set(mod,obj);
            const sig=await execRange(pc+1,end,env,obj);
            record(l,"module "+mod);
            if(sig)return sig;
            pc=end+1;continue;
          }
          if(l.head==="LIST"){
            const m=l.frame.match(/^([a-z][a-z0-9_]*)\s*=\s*(.*)$/);
            const items=m[2].trim()?splitTop(m[2]):[];
            const values=[];
            for(const it of items)values.push(await ev(it,env));
            env.set(m[1],values);last=values;record(l,traceJson(values));pc++;continue;
          }
          if(l.head==="PUSH"){
            const [name,valueExpr]=splitTop(l.frame);
            if(!env.has(name.trim()))throw new Error(`unknown variable ${name.trim()}`);
            const arr=env.get(name.trim());
            if(!Array.isArray(arr))throw new Error(`PUSH needs a list ${name}`);
            arr.push(await ev(valueExpr,env));last=arr;
            record(l,traceJson(arr));pc++;continue;
          }
          if(l.head==="SETAT"){
            const parts=splitTop(l.frame);
            if(!env.has(parts[0].trim()))throw new Error(`unknown variable ${parts[0].trim()}`);
            const arr=env.get(parts[0].trim());
            if(!Array.isArray(arr))throw new Error("SETAT needs a list");
            const idx=await ev(parts[1],env);
            if(!Number.isInteger(idx)||idx<0||idx>=arr.length)
              throw new Error(`index ${idx} out of bounds len ${arr.length}`);
            arr[idx]=await ev(parts[2],env);last=arr;
            record(l,traceJson(arr));pc++;continue;
          }
          if(l.head==="INTERFACE"){
            record(l,"interface "+(l.frame.match(/^([A-Z][A-Za-z0-9_]*)/)||[])[1]);pc++;continue;
          }
          if(l.head==="RECORD"){
            const m=l.frame.match(/^([a-z][a-z0-9_]*)(?:\s*:\s*[A-Z][A-Za-z0-9_]*)?\s*=\s*(.*)$/);
            const obj={};
            for(const part of m[2].trim()?splitTop(m[2]):[]){
              const fm=part.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.+)$/);
              if(!fm)throw new Error(`RECORD field needs name: value, got ${part}`);
              Object.defineProperty(obj,fm[1],{value:await ev(fm[2],env),
                enumerable:true,writable:true,configurable:true});
            }
            env.set(m[1],obj);last=obj;record(l,traceJson(obj));pc++;continue;
          }
          if(l.head==="SETF"){
            const parts=splitTop(l.frame);
            if(!env.has(parts[0].trim()))throw new Error(`unknown variable ${parts[0].trim()}`);
            const obj=env.get(parts[0].trim());
            if(!obj||typeof obj!=="object"||Array.isArray(obj))
              throw new Error("SETF needs a record");
            Object.defineProperty(obj,parts[1].trim(),
              {value:await ev(parts[2],env),
               enumerable:true,writable:true,configurable:true});
            last=obj;record(l,traceJson(obj));pc++;continue;
          }
          if(l.head==="FN"){
            const parts=l.frame.trim().split(/\s+/);
            const fnValue=function(){};
            fnValue.__jerusalem={name:parts[0],params:parts.slice(1),
              start:pc,end:match.get(pc),closure:env};
            if(moduleObj)Object.defineProperty(moduleObj,parts[0],
              {value:fnValue,enumerable:true,writable:true,configurable:true});
            else env.set(parts[0],fnValue);
            record(l,"defined");pc=match.get(pc)+1;continue;
          }
          if(l.head==="RETURN"){
            const value=await ev(l.frame,env);record(l,displayValue(value));
            return {returnValue:value};
          }
          if(l.head==="SET"){
            const m=l.frame.match(/^([a-z][a-z0-9_]*)\s*=\s*(.+)$/);
            const value=await ev(m[2],env);
            env.set(m[1],value);last=value;
            if(env===globalEnv)mem.set(m[1],displayValue(value));
            record(l,displayValue(value));pc++;continue;
          }
          if(l.head==="PRINT"){
            const value=await ev(l.frame,env);
            output.push(value);last=value;record(l,displayValue(value));pc++;continue;
          }
          if(l.head==="WHEN"){
            const ok=Boolean(await ev(l.frame,env));record(l,ok?"true":"false");
            pc=ok?pc+1:(elseOf.has(pc)?elseOf.get(pc)+1:match.get(pc)+1);continue;
          }
          if(l.head==="ELSE"){record(l,null);pc=match.get(pc)+1;continue;}
          if(l.head==="LOOP"){
            let st=loopState.get(pc);
            if(!st){
              const m=l.frame.match(/^([a-z][a-z0-9_]*)\s+from\s+(.+)\s+to\s+(.+)$/);
              if(m){const cur=await ev(m[2],env),endv=await ev(m[3],env);
                if(typeof cur!=="number"||typeof endv!=="number")
                  throw new Error("LOOP bounds must be numbers");
                st={kind:"for",var:m[1],cur,end:endv};}
              else st={kind:"while",expr:l.frame.replace(/^while\s+/,"")};
              loopState.set(pc,st);
              if(st.kind==="for")env.set(st.var,st.cur);
            }
            const go=st.kind==="for"?st.cur<=st.end:Boolean(await ev(st.expr,env));
            record(l,go?"iterate":"done");
            if(!go){loopState.delete(pc);pc=match.get(pc)+1;}
            else pc++;
            continue;
          }
          if(l.head==="END"){
            const open=match.get(pc);
            if(L[open].head==="LOOP"){
              const st=loopState.get(open);
              if(st?.kind==="for"){st.cur++;env.set(st.var,st.cur);}
              record(l,"loop-back");pc=open;continue;
            }
            record(l,null);pc++;continue;
          }
          if(l.head==="ACT"||l.head==="DELEGATE"){
            const m=l.frame.match(/^([A-Za-z][A-Za-z0-9_-]*)\s*:\s*(.*)$/);
            if(!m)throw new Error(`${l.head} needs tool form [name: args]`);
            const [,name,argText]=m;
            // EXAM-003 G-01/G-02: enforcement at the execution boundary is
            // canonical capability, not name vocabulary. Name tokens
            // (compounds split) are defence in depth; the decisive check
            // is the host-declared capability classification. A tool with
            // no classification is detained by default while HOLD is
            // present, so unseen synonyms/compounds cannot execute.
            const nameBad=splitWords(name).filter(w=>v.held.includes(stem(w)));
            if(nameBad.length)throw new Error(`detention: tool ${name} is held`);
            const entry=(l.head==="ACT"?toolReg:delegateReg).get(name);
            if(!entry)throw new Error(`unregistered ${l.head==="ACT"?"tool":"delegate"} ${name}`);
            const caps=validateCapabilities(entry.capabilities);
            if(!caps)
              throw new Error(`detention: tool ${name} has no capability classification (valid canonical capabilities required); unclassified tools are detained under HOLD (declare non-empty canonical capabilities, e.g. ["compute"])`);
            const badCap=caps.filter(c=>v.held.includes(stem(c)));
            if(badCap.length)throw new Error(`detention: tool ${name} capability ${badCap.join(",")} is held`);
            const fn=entry.run;
            if(typeof fn!=="function")throw new Error(`tool ${name} has no runnable function`);
            const args=argText?argText.split(",").map(x=>x.trim()):[];
            let timer;
            try{last=await Promise.race([fn(args,{memory:Object.fromEntries(mem),held:v.held}),
              new Promise((_,rej)=>{timer=setTimeout(()=>rej(new Error(`tool timeout ${timeoutMs}ms`)),timeoutMs);})]);}
            finally{clearTimeout(timer);}
            results.push({tool:name,args,result:last});
            record(l,displayValue(last));pc++;continue;
          }
          if(l.head==="REMEMBER"){
            const m=l.frame.match(/^([a-z][a-z0-9_-]*)\s*:\s*(.*)$/);
            if(!m)throw new Error("REMEMBER needs [key: value]");
            remember(m[1],m[2]);record(l,m[2]);pc++;continue;
          }
          if(l.head==="LINK"){
            const m=l.frame.match(/^([a-z][a-z0-9_-]*)\s*=\s*([a-z][a-z0-9_-]*)$/);
            if(!m)throw new Error("LINK needs [key = key]");
            link(m[1],m[2]);record(l,"linked");pc++;continue;
          }
          if(l.head==="VERIFY"){
            if(l.operator==="?")throw new Error("VERIFY ? natural-language assertion cannot be mechanically verified");
            const eq=l.frame.match(/^last\s*==\s*(.*)$/);
            const has=l.frame.match(/^contains:\s*(.*)$/);
            let ok;
            if(eq)ok=displayValue(last)===eq[1].trim();
            else if(has)ok=displayValue(last).includes(has[1].trim());
            else ok=Boolean(await ev(l.frame,env));
            record(l,ok?"pass":"fail");
            if(!ok){status="FAIL";reason=`VERIFY failed: last=${displayValue(last)}`;return {halt:true};}
            pc++;continue;
          }
          if(l.head==="CONTEXT"){contextLines.push(`JSD [${l.frame}]`);record(l,"context");pc++;continue;}
          if(l.head==="TARGET"){targetSpec=l.frame;record(l,"target");pc++;continue;}
          if(l.head==="COST"){
            costBudget=Number(l.frame.match(/\d+(\.\d+)?/)[0]);
            record(l,String(costBudget));pc++;continue;
          }
          if(l.head==="PREDICT"){
            needJepa();
            const cand=candidate(l.frame==="target"&&targetSpec?targetSpec:l.frame);
            lastEnergy=jepa.energy(contextLines.length?contextLines:["JSD [empty]"],cand);
            last=lastEnergy;results.push({tool:"PREDICT",args:[cand],result:lastEnergy});
            record(l,lastEnergy.toFixed(6));
            if(costBudget!==null&&lastEnergy>costBudget){
              status="FAIL";reason=`COST exceeded: energy ${lastEnergy.toFixed(4)} > ${costBudget}`;
              return {halt:true};}
            pc++;continue;
          }
          if(l.head==="ROLLOUT"){
            needJepa();
            const ctx=[...(contextLines.length?contextLines:["JSD [empty]"])];
            let total=0;
            for(const spec of l.items){const cand=candidate(spec);
              total+=jepa.energy(ctx,cand);ctx.push(cand);}
            lastEnergy=total;last=total;
            results.push({tool:"ROLLOUT",args:l.items,result:total});
            record(l,total.toFixed(6));
            if(costBudget!==null&&total>costBudget){
              status="FAIL";reason=`COST exceeded: rollout energy ${total.toFixed(4)} > ${costBudget}`;
              return {halt:true};}
            pc++;continue;
          }
          if(l.head==="ENERGY"){
            if(lastEnergy===null)throw new Error("ENERGY before PREDICT");
            const max=Number(l.frame.match(/\d+(\.\d+)?/)[0]);
            const ok=lastEnergy<=max;record(l,ok?"pass":"surprise");
            if(!ok){status="FAIL";reason=`ENERGY surprise ${lastEnergy.toFixed(4)} > ${max}: SHK, ask or replan`;
              return {halt:true};}
            pc++;continue;
          }
          if(l.head==="ASK"){record(l,"waiting");status="WAITING";reason=l.frame;return {halt:true};}
          if(l.head==="STOP"){record(l,"stopped");status="STOPPED";return {halt:true};}
          record(l,null);pc++;
        }catch(e){
          if(e.__halt)return {halt:true};
          record(l,"error: "+e.message);status="FAIL";reason=e.message;
          return {halt:true};
        }
      }
      return null;
    }
    try{await execRange(0,L.length,globalEnv);}
    catch(e){status="FAIL";reason=e.message;}
    // A12: traceMode "none" carries no proof (null), never the
    // GENESIS placeholder a consumer could misread as a proof.
    const proof=traceMode==="none"?null:prev;
    return {status,reason,trace,proof,results,output,steps,
      vars:Object.fromEntries(globalEnv.vars),
      memory:Object.fromEntries(mem),
      traceValid:proof===null?false:verifyTrace(trace,proof)};
  }
  // A15: runs on one runtime are serialised in call order. Memory/
  // links are runtime-level (session persistence), so concurrent
  // interleaving leaked one run's writes into another's result.
  // Bound: a tool must not re-enter run() on the same runtime
  // (it would wait for itself); use a separate runtime there.
  let runQueue=Promise.resolve();
  const run=text=>{
    const p=runQueue.then(()=>runInner(text));
    runQueue=p.then(()=>{},()=>{});
    return p;
  };
  return {run,
    snapshot:()=>({memory:Object.fromEntries(mem),
      links:Object.fromEntries([...links].map(([k,s])=>[k,[...s]]))}),
    restore:snap=>{const valid=validateSnapshot(snap); // atomic: validate first
      mem.clear();valid.memory.forEach(([k,v])=>mem.set(k,v));
      links.clear();valid.links.forEach(([k,arr])=>links.set(k,new Set(arr)));}};
}
// Explicit capability classification for host tools. Plain functions are
// unclassified and detained under HOLD; classify(fn,["compute"]) or
// {capabilities:["compute"],run:fn} declares the canonical capability.
export function classifyTool(fn,capabilities){
  if(typeof fn!=="function")throw new Error("classifyTool needs a function");
  const caps=validateCapabilities(capabilities);
  if(!caps)throw new Error(
    `classifyTool needs non-empty canonical capabilities: ${CANONICAL_CAPABILITIES.join("/")}`);
  Object.defineProperty(fn,"capabilities",{value:Object.freeze(caps),enumerable:true});return fn;
}
export const demoTools={
  echo:classifyTool(args=>args.join(", "),["compute"]),
  add:classifyTool(args=>args.reduce((a,x)=>a+Number(x),0),["compute"]),
  upper:classifyTool(args=>args.join(" ").toUpperCase(),["compute"]),
  count:classifyTool(args=>args.join(" ").length,["compute"]),
};

// Detention-gated file tools: host registers them, paths cannot
// escape the given directory. Language has no hands of its own.
export function fileTools(dir){
  const root=path.resolve(String(dir));
  const safe=name=>{
    const file=path.resolve(root,String(name));
    // Separator-boundary containment: a sibling sharing the root's
    // name prefix (foo2 next to foo) is outside, not inside.
    if(file!==root&&!file.startsWith(root+path.sep))
      throw new Error("path escapes file directory");
    // Symlink law (same as pkg/host): the caller-chosen root may
    // itself be a symlink, but no component below it may be one, so
    // a planted link cannot redirect a read/write outside. Bound:
    // check-then-open TOCTOU remains (Node has no openat2 here).
    let cur=root;
    try{cur=fs.realpathSync(root);}catch{return file;}
    for(const part of path.relative(root,file).split(path.sep)){
      if(!part)continue;
      cur=path.join(cur,part);
      let st;try{st=fs.lstatSync(cur);}catch{break;}
      if(st.isSymbolicLink())
        throw new Error("path escapes file directory");
    }
    return file;
  };
  return {
    readfile:classifyTool(args=>fs.readFileSync(safe(args[0]),"utf8"),["read"]),
    writefile:classifyTool(args=>{fs.mkdirSync(dir,{recursive:true});
      fs.writeFileSync(safe(args[0]),args.slice(1).join(" "));return "written";},["write"]),
    listfiles:classifyTool(()=>fs.existsSync(dir)?fs.readdirSync(dir).join(","):"",["read"]),
  };
}
export function clockTools(now=()=>new Date()){
  return {today:classifyTool(()=>now().toISOString().slice(0,10),["read"]),
          nowms:classifyTool(()=>now().getTime(),["read"])};
}
