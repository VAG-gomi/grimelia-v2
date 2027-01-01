import {validate} from "./validator.mjs";
import {parseExpr} from "./expr.mjs";
import fs from "node:fs";import path from "node:path";
import {BUILTIN_JS_ENTRIES,BUILTIN_JS_PRELUDE,BUILTINS} from "./builtins.mjs";
import {fileURLToPath} from "node:url";
// A5: explicit call-depth bound for native-JS recursion. The
// interpreter (async) and browser (stack machine) recurse far
// deeper; fast/selfhost fail deterministically here instead of
// overflowing the host stack at a host-dependent threshold.
// Use runAuto/interpreter for deeper recursion.
export const MAX_CALL_DEPTH=1000;
const STD_DIR=path.join(path.dirname(fileURLToPath(import.meta.url)),"..","std");
// Jerusalem -> native JS codegen for the programming core.
// Reference interpreter stays truth; codegen must match it identically:
// single namespace (builtins are initial bindings in __b, shadowed by
// user definitions in __v / FN-local slots; later definition wins),
// exact arity, integer indices, strict operators, own-field access,
// executable top-level MODULE, FN with no RETURN yields null.
const PROG=new Set(["SET","WHEN","ELSE","LOOP","END","FN","RETURN","PRINT","LIST","PUSH","SETAT","MODULE","RECORD","SETF","VERIFY"]);
const SKIP=new Set(["ASL","GOAL","HOLD","REPORT","JSD","CONTEXT","TARGET","COST","INTERFACE"]);
let scopeStack=[],fnSeq=0,promoted=new Set(),hasVerify=false,assignedTop=new Set(),factoryVars=new Set(),directFns=new Map(),definedDirect=new Map(),batchStack=[],curMaxSteps=10000000;
const curFrame=()=>scopeStack[scopeStack.length-1]||null;
// Lexical capture: reads search enclosing FN frames (unique JS names
// per frame, so shadowing cannot TDZ/collide); writes stay in the
// current frame. A local slot holding __UNDEF means "not set yet in
// this frame": reads fall through to the global/builtin binding,
// matching the interpreter's environment chain.
function readVar(name){
  for(let i=scopeStack.length-1;i>=0;i--){const f=scopeStack[i];
    if(f.params.has(name))return `__p${f.id}_${name}`;
    if(f.locals.has(name))
      return `__chkCap(__l${f.id}_${name},${JSON.stringify(name)})`;}
  if(promoted.has(name)){
    const frame=curFrame();
    if(Object.prototype.hasOwnProperty.call(BUILTINS,name)||assignedTop.has(name)||(frame&&frame.assigned&&frame.assigned.has(name)))
      return `__g_${name}`;
    return `(__g_${name}!==__UNDEF?__g_${name}:__getv(${JSON.stringify(name)}))`;}
  return `__getv(${JSON.stringify(name)})`;
}
function writeVar(name){
  const f=curFrame();
  if(f&&f.params.has(name))return `__p${f.id}_${name}`;
  if(f&&f.locals.has(name))return `__l${f.id}_${name}`;
  if(promoted.has(name))return `__g_${name}`;
  return `__v[${JSON.stringify(name)}]`;
}
function capturedInit(name){
  for(let i=scopeStack.length-1;i>=0;i--){const f=scopeStack[i];
    if(f.params.has(name))return `__p${f.id}_${name}`;
    if(f.locals.has(name))
      return `(__l${f.id}_${name}!==__UNDEF?__l${f.id}_${name}:__getvOrUndef(${JSON.stringify(name)}))`;}
  if(promoted.has(name))return `__g_${name}`;
  return `__getvOrUndef(${JSON.stringify(name)})`;
}
// Partial step batches of loops enclosing the current point in the
// current FN. They must sync+check before any call: otherwise a
// recursive FN whose loop never fills a batch accumulates unbounded
// uncounted work (refuter REAL-2).
function enclosingBatches(){
  const out=[];
  for(let i=batchStack.length-1;i>=0;i--){
    if(batchStack[i]==="FN")break;
    out.push(batchStack[i]);}
  return out;
}
function exprJs(src){
  const gen=(n,d=0)=>{
    if("lit"in n){
      // A2: JSON.stringify(Infinity) is "null"; emit the value.
      if(typeof n.lit==="number"&&!Number.isFinite(n.lit))
        return n.lit>0?"Infinity":"(-Infinity)";
      return JSON.stringify(n.lit);}
    if(n.var)return readVar(n.var);
    if(n.field)return `__field(${gen(n.field,d)},${JSON.stringify(n.name)})`;
    if(n.call){
      const batches=enclosingBatches();
      const sync=batches.length?"("+batches.map(b=>`__steps+=1024-${b},${b}=1024`).join(",")+
        `,__steps>${curMaxSteps}&&__capThrow(),`:"";
      const wrap=r=>sync?sync+r+")":r;
      const args=n.args.map(a=>gen(a,d+2));
      const frame=curFrame();
      if(n.call.var&&directFns.has(n.call.var)&&directFns.get(n.call.var)===args.length&&args.length<=4
        &&!scopeStack.some(f=>f.params.has(n.call.var)||f.locals.has(n.call.var))){
        const id=frame&&frame.fnName===n.call.var&&frame.hoist?frame.id:definedDirect.get(n.call.var);
        if(id!==undefined)return wrap(`__direct${args.length}(__fn${id}${args.length?","+args.join(","):""})`);
      }
      const callee=gen(n.call,d);
      if(args.length<=4)return wrap(`__call${args.length}(${callee},${JSON.stringify(n.name)}${args.length?","+args.join(","):""})`);
      return wrap(`__invoke(${callee},${JSON.stringify(n.name)},[${args.join(",")}])`);}
    if(n.op==="neg")return `__neg(${gen(n.l,d)})`;
    if(n.op==="not")return `(!(${gen(n.l,d)}))`;
    if(n.op==="&&")return `(Boolean(${gen(n.l,d)}) && Boolean(${gen(n.r,d)}))`;
    if(n.op==="||")return `(Boolean(${gen(n.l,d)}) || Boolean(${gen(n.r,d)}))`;
    const OP={"+":"__add","-":"__sub","*":"__mul","/":"__div","%":"__mod","<":"__lt",">":"__gt","<=":"__le",">=":"__ge"};
    if(n.op==="==")return `(${gen(n.l,d)}===${gen(n.r,d+2)})`;
    if(n.op==="!=")return `(${gen(n.l,d)}!==${gen(n.r,d+2)})`;
    if(OP[n.op]&&d<20){
      const a=gen(n.l,d+2),b=gen(n.r,d+2);
      // Pure operands (promoted/param identifiers, literals) can be
      // re-read for the typeof guard with no temps and no double
      // evaluation of anything observable; impure operands keep temps.
      const pure=x=>/^(__g_|__p\d+_)[a-z][a-z0-9_]*$/.test(x)||/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(x)||x==="true"||x==="false"||x==="null";
      if(pure(a)&&pure(b)){
        const zero=(n.op==="/"||n.op==="%")?`&&${b}!==0`:"";
        return `(typeof ${a}==="number"&&typeof ${b}==="number"${zero}?${a}${n.op}${b}:${OP[n.op]}(${a},${b}))`;}
      const t=`__t${scopeStack.length}_${d}`,u=`__t${scopeStack.length}_${d+1}`;
      const zero=(n.op==="/"||n.op==="%")?`&&${u}!==0`:"";
      return `((${t}=${a}),(${u}=${b}),typeof ${t}==="number"&&typeof ${u}==="number"${zero}?${t}${n.op}${u}:${OP[n.op]}(${t},${u}))`;}
    if(OP[n.op])return `${OP[n.op]}(${gen(n.l,d)},${gen(n.r,d)})`;
    return `__bin(${JSON.stringify(n.op)},${gen(n.l,d)},${gen(n.r,d)})`;
  };
  return gen(parseExpr(src));
}
export function compileToJs(text,{maxSteps=10000000,importDir=null}={}){
  // A13: never interpolate an unvalidated option into generated JS.
  if(typeof maxSteps!=="number"||!Number.isFinite(maxSteps)||maxSteps<0)
    throw new Error(`compileToJs: maxSteps must be a finite non-negative number, got ${typeof maxSteps==="string"?JSON.stringify(maxSteps):String(maxSteps)}`);
  if(importDir!==null&&typeof importDir!=="string")
    throw new Error("compileToJs: importDir must be a string or null");
  const expand=(src,seen)=>{
    return src.split(/\r?\n/).flatMap(line=>{
      const m=line.trim().match(/^IMPORT(?:\s+[!?>~&])?(?:\s+@[NKSJ])?\s*\[([a-z][a-z0-9_-]*)\]$/);
      if(!m)return [line];
      if(seen.has(m[1]))throw new Error(`import cycle ${m[1]}`);
      // A9: containment on real paths (symlink cannot escape).
      let file=null;
      if(importDir){
        const candidate=path.join(importDir,`${m[1]}.jerusalem`);
        let exists=true;try{fs.lstatSync(candidate);}catch{exists=false;}
        if(exists){
          let real,root;
          try{real=fs.realpathSync(candidate);root=fs.realpathSync(importDir);}
          catch{throw new Error(`import not found ${m[1]}`);}
          if(real!==root&&!real.startsWith(root+path.sep))
            throw new Error("import escapes importDir");
          if(!fs.statSync(real).isFile())
            throw new Error(`import not found ${m[1]}`);
          file=real;
        }
      }
      if(!file){
        const stdFile=path.join(STD_DIR,`${m[1]}.jerusalem`);
        if(fs.existsSync(stdFile))file=stdFile;
        else throw new Error(`import not found ${m[1]}`);
      }
      // A10: read fresh every compile; no cache to go stale when
      // an imported file changes in a long-lived process.
      const imported=fs.readFileSync(file,"utf8");
      {let depth=0;
       for(const line of imported.split(/\r?\n/)){
         const hm=line.trim().match(/^([A-Z]+)/); if(!hm)continue;
         const head=hm[1];
         if(["ACT","DELEGATE","ASK"].includes(head))
           throw new Error(`import ${m[1]} cannot act: detained`);
         if(depth===0&&!["ASL","GOAL","HOLD","SHK","TNQ","JSD","MODULE","FN","IMPORT","END"].includes(head))
           throw new Error(`import ${m[1]} is declaration-only: ${head} detained`);
         if(["MODULE","FN","WHEN","LOOP"].includes(head))depth++;
         if(head==="END")depth=Math.max(0,depth-1);
       }}
      return expand(imported,new Set([...seen,m[1]])).split(/\r?\n/);
    }).join("\n");
  };
  text=expand(text,new Set());
  scopeStack=[];fnSeq=0;batchStack=[];curMaxSteps=maxSteps;
  const v=validate(text);
  if(v.verdict!=="PASS")throw new Error("gate blocked: "+v.reason);
  promoted=new Set();assignedTop=new Set();factoryVars=new Set();hasVerify=v.ast.lines.some(l=>l.head==="VERIFY");
  {let d=0;const stack=[];
   for(const l of v.ast.lines){
     if(l.head==="END"){const k=stack.pop();if(k==="FN"||k==="MODULE")d--;continue;}
     if(d>0){for(const w of l.frame.matchAll(/[a-z][a-z0-9_]*/g))factoryVars.add(w[0]);}
     if(d===0){
       const tm=l.frame.match(/^([a-z][a-z0-9_]*)\s*=/);
       if(["SET","LIST","RECORD"].includes(l.head)&&tm)promoted.add(tm[1]);
       if(l.head==="LOOP"){const lm=l.frame.match(/^([a-z][a-z0-9_]*)\s+from\s+/);if(lm)promoted.add(lm[1]);}
       if(l.head==="FN"){const fnName=l.frame.trim().split(/\s+/)[0];promoted.add(fnName);factoryVars.add(fnName);}
     }
     if(["WHEN","LOOP","FN","MODULE"].includes(l.head)){stack.push(l.head);if(l.head==="FN"||l.head==="MODULE")d++;}
   }
   {const defs=new Map(),assigned=new Set();
    let d=0;const stack=[];
    for(const l of v.ast.lines){
      if(l.head==="END"){const k=stack.pop();if(k==="FN"||k==="MODULE")d--;continue;}
      const tm=l.frame.match(/^([a-z][a-z0-9_]*)\s*=/);
      if(["SET","LIST","RECORD"].includes(l.head)&&tm)assigned.add(tm[1]);
      if(l.head==="LOOP"){const lm=l.frame.match(/^([a-z][a-z0-9_]*)\s+from\s+/);if(lm)assigned.add(lm[1]);}
      if(l.head==="FN"){
        const parts=l.frame.trim().split(/\s+/);
        if(d===0&&!defs.has(parts[0]))defs.set(parts[0],parts.length-1);
        else assigned.add(parts[0]);
      }
      if(["WHEN","LOOP","FN","MODULE"].includes(l.head)){stack.push(l.head);if(l.head==="FN"||l.head==="MODULE")d++;}
    }
    directFns=new Map([...defs].filter(([n])=>!assigned.has(n)));
    definedDirect=new Map();
   }}
  // Only helpers the generated body references are emitted (cold
  // compile cost); closure over helper-to-helper references below.
  const HELPERS=[
    ["__display",'__display=v=>{if(typeof v==="function")return "<function>";'+
    'if(v!==null&&typeof v==="object"){const seen=new Set();try{return JSON.stringify(v,(k,x)=>{'+
    'if(typeof x==="function")return "<function>";'+
    'if(x!==null&&typeof x==="object"){if(seen.has(x))return "<circular>";seen.add(x);}return x;});}'+
    'catch{return "<unserializable>";}}return String(v);};'],
    ["__tn",'__tn=v=>v===null?"null":Array.isArray(v)?"list":typeof v;'],
    ["__bin",'__bin=(op,a,b)=>{switch(op){'+
    'case "+":if(typeof a==="number"&&typeof b==="number")return a+b;'+
    'if((typeof a==="string"||typeof b==="string")&&["string","number","boolean"].includes(typeof a)&&["string","number","boolean"].includes(typeof b))return String(a)+String(b);'+
    'throw new Error("+ needs numbers or string concatenation, got "+__tn(a)+" + "+__tn(b));'+
    'case "-":case "*":case "/":case "%":'+
    'if(typeof a!=="number"||typeof b!=="number")throw new Error(op+" needs numbers, got "+__tn(a)+" "+op+" "+__tn(b));'+
    'if((op==="/"||op==="%")&&b===0)throw new Error(op==="/"?"division by zero":"modulo by zero");'+
    'return op==="-"?a-b:op==="*"?a*b:op==="/"?a/b:a%b;'+
    'case "==":return a===b;case "!=":return a!==b;'+
    'default:if(!((typeof a==="number"&&typeof b==="number")||(typeof a==="string"&&typeof b==="string")))'+
    'throw new Error(op+" needs two numbers or two strings, got "+__tn(a)+" "+op+" "+__tn(b));'+
    'return op==="<"?a<b:op===">"?a>b:op==="<="?a<=b:a>=b;}};'],
    ["__add",'__add=(a,b)=>{if(typeof a==="number"&&typeof b==="number")return a+b;'+
    'const ta=typeof a,tb=typeof b;if((ta==="string"||tb==="string")&&(ta==="string"||ta==="number"||ta==="boolean")&&(tb==="string"||tb==="number"||tb==="boolean"))return String(a)+String(b);'+
    'throw new Error("+ needs numbers or string concatenation, got "+__tn(a)+" + "+__tn(b));};'],
    ["__sub",'__sub=(a,b)=>{if(typeof a!=="number"||typeof b!=="number")throw new Error("- needs numbers, got "+__tn(a)+" - "+__tn(b));return a-b;};'],
    ["__mul",'__mul=(a,b)=>{if(typeof a!=="number"||typeof b!=="number")throw new Error("* needs numbers, got "+__tn(a)+" * "+__tn(b));return a*b;};'],
    ["__div",'__div=(a,b)=>{if(typeof a!=="number"||typeof b!=="number")throw new Error("/ needs numbers, got "+__tn(a)+" / "+__tn(b));if(b===0)throw new Error("division by zero");return a/b;};'],
    ["__mod",'__mod=(a,b)=>{if(typeof a!=="number"||typeof b!=="number")throw new Error("% needs numbers, got "+__tn(a)+" % "+__tn(b));if(b===0)throw new Error("modulo by zero");return a%b;};'],
    ["__cmp",'__cmp=(op,a,b)=>{const ta=typeof a;if(!((ta==="number"&&typeof b==="number")||(ta==="string"&&typeof b==="string")))throw new Error(op+" needs two numbers or two strings, got "+__tn(a)+" "+op+" "+__tn(b));return op==="<"?a<b:op===">"?a>b:op==="<="?a<=b:a>=b;};'],
    ["__lt",'__lt=(a,b)=>typeof a==="number"&&typeof b==="number"?a<b:__cmp("<",a,b);'],
    ["__gt",'__gt=(a,b)=>typeof a==="number"&&typeof b==="number"?a>b:__cmp(">",a,b);'],
    ["__le",'__le=(a,b)=>typeof a==="number"&&typeof b==="number"?a<=b:__cmp("<=",a,b);'],
    ["__ge",'__ge=(a,b)=>typeof a==="number"&&typeof b==="number"?a>=b:__cmp(">=",a,b);'],
    ["__eq",'__eq=(a,b)=>a===b;'],["__ne",'__ne=(a,b)=>a!==b;'],
    ["__neg",'__neg=a=>{if(typeof a!=="number")throw new Error("unary - needs a number, got "+__tn(a));return -a;};'],
    ["__field",'__field=(o,f)=>{if(!o||typeof o!=="object"||Array.isArray(o))throw new Error("field access ."+f+" needs a record");'+
    'if(!Object.prototype.hasOwnProperty.call(o,f))throw new Error("no field "+f);return o[f];};'],
    ["__push",'__push=(a,v)=>{if(!Array.isArray(a))throw new Error("PUSH needs a list");a.push(v);return a;};'],
    ["__setat",'__setat=(a,i,v)=>{if(!Array.isArray(a))throw new Error("SETAT needs a list");'+
    'if(!Number.isInteger(i)||i<0||i>=a.length)throw new Error("index "+i+" out of bounds len "+a.length);a[i]=v;return a;};'],
    ["__record",'__record=(...kv)=>{const o={};for(let i=0;i<kv.length;i+=2)'+
    'Object.defineProperty(o,kv[i],{value:kv[i+1],enumerable:true,writable:true,configurable:true});return o;};'],
    ["__setf",'__setf=(o,f,v)=>{if(!o||typeof o!=="object"||Array.isArray(o))throw new Error("SETF needs a record");'+
    'Object.defineProperty(o,f,{value:v,enumerable:true,writable:true,configurable:true});return o;};'],
    ["__capThrow",'__capThrow=()=>{throw new Error("step cap exceeded");};'],
    ["__loopNum",'__loopNum=v=>{if(typeof v!=="number")throw new Error("LOOP bounds must be numbers");return v;};'],
    ["__UNDEF",'__UNDEF=Symbol("undef");'],
    ["__getv",'__getv=n=>{if(Object.prototype.hasOwnProperty.call(__v,n))return __v[n];'+
    'if(Object.prototype.hasOwnProperty.call(__b,n))return __b[n];'+
    'throw new Error("unknown variable "+n);};'],
    ["__getvOrUndef",'__getvOrUndef=n=>Object.prototype.hasOwnProperty.call(__v,n)?__v[n]:'+
    'Object.prototype.hasOwnProperty.call(__b,n)?__b[n]:__UNDEF;'],
    ["__chkCap",'__chkCap=(v,n)=>v!==__UNDEF?v:__getv(n);'],
    ["__invoke",'__invoke=(fn,name,args)=>{if(typeof fn!=="function")throw new Error("not callable: "+name);'+
    'if(args.length!==fn.length)throw new Error(name+" expects "+fn.length+" args, got "+args.length);'+
    `if(++__depth>${MAX_CALL_DEPTH}){__depth--;throw new Error("call depth cap ${MAX_CALL_DEPTH} exceeded (fast/selfhost bound; use interpreter/runAuto for deeper recursion)");}`+
    'try{const __r=fn(...args);__depth--;return __r;}catch(__e){__depth--;throw __e;}};'],
    ["__chkCall",'__chkCall=(fn,name,n)=>{if(typeof fn!=="function")throw new Error("not callable: "+name);'+
    'if(fn.length!==n)throw new Error(name+" expects "+fn.length+" args, got "+n);'+
    `if(++__depth>${MAX_CALL_DEPTH}){__depth--;throw new Error("call depth cap ${MAX_CALL_DEPTH} exceeded (fast/selfhost bound; use interpreter/runAuto for deeper recursion)");}};`],
    ["__call0",'__call0=(fn,name)=>{__chkCall(fn,name,0);try{const __r=fn();__depth--;return __r;}catch(__e){__depth--;throw __e;}};'],
    ["__call1",'__call1=(fn,name,a)=>{__chkCall(fn,name,1);try{const __r=fn(a);__depth--;return __r;}catch(__e){__depth--;throw __e;}};'],
    ["__call2",'__call2=(fn,name,a,b)=>{__chkCall(fn,name,2);try{const __r=fn(a,b);__depth--;return __r;}catch(__e){__depth--;throw __e;}};'],
    ["__call3",'__call3=(fn,name,a,b,c)=>{__chkCall(fn,name,3);try{const __r=fn(a,b,c);__depth--;return __r;}catch(__e){__depth--;throw __e;}};'],
    ["__call4",'__call4=(fn,name,a,b,c,d)=>{__chkCall(fn,name,4);try{const __r=fn(a,b,c,d);__depth--;return __r;}catch(__e){__depth--;throw __e;}};'],
    ["__direct0",'__direct0=fn=>{if(++__depth>1000){__depth--;throw new Error("call depth cap 1000 exceeded (fast/selfhost bound; use interpreter/runAuto for deeper recursion)");}try{const __r=fn();__depth--;return __r;}catch(__e){__depth--;throw __e;}};'],
    ["__direct1",'__direct1=(fn,a)=>{if(++__depth>1000){__depth--;throw new Error("call depth cap 1000 exceeded (fast/selfhost bound; use interpreter/runAuto for deeper recursion)");}try{const __r=fn(a);__depth--;return __r;}catch(__e){__depth--;throw __e;}};'],
    ["__direct2",'__direct2=(fn,a,b)=>{if(++__depth>1000){__depth--;throw new Error("call depth cap 1000 exceeded (fast/selfhost bound; use interpreter/runAuto for deeper recursion)");}try{const __r=fn(a,b);__depth--;return __r;}catch(__e){__depth--;throw __e;}};'],
    ["__direct3",'__direct3=(fn,a,b,c)=>{if(++__depth>1000){__depth--;throw new Error("call depth cap 1000 exceeded (fast/selfhost bound; use interpreter/runAuto for deeper recursion)");}try{const __r=fn(a,b,c);__depth--;return __r;}catch(__e){__depth--;throw __e;}};'],
    ["__direct4",'__direct4=(fn,a,b,c,d)=>{if(++__depth>1000){__depth--;throw new Error("call depth cap 1000 exceeded (fast/selfhost bound; use interpreter/runAuto for deeper recursion)");}try{const __r=fn(a,b,c,d);__depth--;return __r;}catch(__e){__depth--;throw __e;}};']];
  const factoryDecls=[];
  for(const name of promoted)if(factoryVars.has(name))
    factoryDecls.push(Object.prototype.hasOwnProperty.call(BUILTINS,name)?`let __g_${name}=__b[${JSON.stringify(name)}];`:`let __g_${name}=__UNDEF;`);
  let depth=0;const blocks=[];let loopSeq=0;
  const splitTop=s=>{const out=[];let d=0,cur="",q=null;
    for(const c of s){if(q){cur+=c;if(c===q)q=null;continue;}
      if(c==='"'||c==="'"){q=c;cur+=c;continue;}
      if(c==="(")d++;if(c===")")d--;
      if(c===","&&d===0){out.push(cur.trim());cur="";continue;}cur+=c;}
    out.push(cur.trim());return out;};
  const main=[],fnDefs=[];let emitTarget=main;
  const emit=s=>emitTarget.push("  ".repeat(depth)+s);
  const currentModule=()=>{
    for(let i=blocks.length-1;i>=0;i--){
      if(blocks[i].fn)return null;
      if(blocks[i].module)return blocks[i].module;
    }
    return null;
  };
  for(let li=0;li<v.ast.lines.length;li++){const l=v.ast.lines[li];
    if(SKIP.has(l.head))continue;
    if(!PROG.has(l.head))
      throw new Error(`codegen does not cover ${l.head}; use interpreter`);
    switch(l.head){
      case "SET":{const m=l.frame.match(/^([a-z][a-z0-9_]*)\s*=\s*(.+)$/s);
        emit(hasVerify?`__last = (${writeVar(m[1])} = ${exprJs(m[2])});`:`${writeVar(m[1])} = ${exprJs(m[2])};`);
        if(blocks.length===0)assignedTop.add(m[1]);break;}
      case "PRINT":emit(hasVerify?`__last = ${exprJs(l.frame)}; __out.push(__last);`:`__out.push(${exprJs(l.frame)});`);break;
      case "VERIFY":{
        if(l.operator==="?"){emit(`throw new Error("VERIFY ? natural-language assertion cannot be mechanically verified");`);break;}
        const eq=l.frame.match(/^last\s*==\s*(.*)$/s);
        const has=l.frame.match(/^contains:\s*(.*)$/s);
        if(eq)emit(`if (__display(__last) !== ${JSON.stringify(eq[1].trim())}) throw new Error("VERIFY failed");`);
        else if(has)emit(`if (!__display(__last).includes(${JSON.stringify(has[1].trim())})) throw new Error("VERIFY failed");`);
        else emit(`if (!(${exprJs(l.frame)})) throw new Error("VERIFY failed");`);
        break;}
      case "WHEN":emit(`if (${exprJs(l.frame)}) {`);depth++;blocks.push({kind:"WHEN"});break;
      case "ELSE":depth--;emit("} else {");depth++;break;
      case "LOOP":{
        const m=l.frame.match(/^([a-z][a-z0-9_]*)\s+from\s+(.+)\s+to\s+(.+)$/s);
        if(m){// Bound/counter fixed at entry; body mutation of the
          // bound or loop var does not move the counter.
          const id=loopSeq++,cur=`__cur${id}`,endVar=`__end${id}`,batch=`__batch${id}`,lv=writeVar(m[1]);
          // Step cap checked per 1024 iterations (local countdown,
          // synced at loop end and before RETURN): a per-iteration
          // store to the shared counter blocks JIT loop optimisation.
          // Cap checked at every sync (batch fill, loop end, RETURN,
          // before calls) so nesting/recursion cannot bypass it;
          // throw may lag <1024 iterations within one loop level.
          emit(`{ let ${cur} = __loopNum(${exprJs(m[2])}), ${endVar} = __loopNum(${exprJs(m[3])}), ${batch} = 1024; ${lv} = ${cur};`);
          emit(`while (${cur} <= ${endVar}) { if(--${batch}===0){__steps+=1024;if(__steps>${maxSteps})throw new Error("step cap exceeded");${batch}=1024;} ${lv} = ${cur};`);
          if(blocks.length===0&&scopeStack.length===0)assignedTop.add(m[1]);depth++;blocks.push({loopFor:{cur,lv,batch}});batchStack.push(batch);break;}
        const wid=loopSeq++,wbatch=`__batch${wid}`;
        emit(`{ let ${wbatch} = 1024; while (${exprJs(l.frame.replace(/^while\s+/,""))}) { if(--${wbatch}===0){__steps+=1024;if(__steps>${maxSteps})throw new Error("step cap exceeded");${wbatch}=1024;}`);
        depth++;blocks.push({kind:"LOOP",batch:wbatch});batchStack.push(wbatch);break;}
      case "MODULE":{
        const name=l.frame.trim();
        emit(`__v[${JSON.stringify(name)}] = {};`);
        blocks.push({module:name});break;}
      case "LIST":{const m=l.frame.match(/^([a-z][a-z0-9_]*)\s*=\s*(.*)$/s);
        const items=m[2].trim()?splitTop(m[2]).map(exprJs):[];
        emit(hasVerify?`__last = (${writeVar(m[1])} = [${items.join(",")}]);`:`${writeVar(m[1])} = [${items.join(",")}];`);
        if(blocks.length===0)assignedTop.add(m[1]);break;}
      case "PUSH":{const parts=splitTop(l.frame);
        emit(hasVerify?`__last = __push(${readVar(parts[0].trim())}, ${exprJs(parts[1])});`:`__push(${readVar(parts[0].trim())}, ${exprJs(parts[1])});`);break;}
      case "SETAT":{const parts=splitTop(l.frame);
        emit(hasVerify?`__last = __setat(${readVar(parts[0].trim())}, ${exprJs(parts[1])}, ${exprJs(parts[2])});`:`__setat(${readVar(parts[0].trim())}, ${exprJs(parts[1])}, ${exprJs(parts[2])});`);break;}
      case "RECORD":{const m=l.frame.match(/^([a-z][a-z0-9_]*)(?:\s*:\s*[A-Z][A-Za-z0-9_]*)?\s*=\s*(.*)$/s);
        const fields=m[2].trim()?splitTop(m[2]).flatMap(part=>{
          const fm=part.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.+)$/s);
          return [JSON.stringify(fm[1]),exprJs(fm[2])];}):[];
        emit(hasVerify?`__last = (${writeVar(m[1])} = __record(${fields.join(",")}));`:`${writeVar(m[1])} = __record(${fields.join(",")});`);
        if(blocks.length===0)assignedTop.add(m[1]);break;}
      case "SETF":{const parts=splitTop(l.frame);
        emit(hasVerify?`__last = __setf(${readVar(parts[0].trim())}, ${JSON.stringify(parts[1].trim())}, ${exprJs(parts[2])});`:`__setf(${readVar(parts[0].trim())}, ${JSON.stringify(parts[1].trim())}, ${exprJs(parts[2])});`);break;}
      case "FN":{const parts=l.frame.trim().split(/\s+/);
        const id=fnSeq++;
        const params=new Set(parts.slice(1)),locals=new Set();
        // Pre-scan this FN's own locals (not nested FN bodies):
        // SET/LIST/RECORD targets, LOOP variables and nested FN
        // names are FN-local and must not leak into __v.
        const scanStack=[];
        for(let j=li+1;j<v.ast.lines.length;j++){const s=v.ast.lines[j];
          if(scanStack.length===0&&s.head==="END")break;
          if(["WHEN","LOOP","FN","MODULE"].includes(s.head)){
            if(!scanStack.some(x=>x==="FN"||x==="MODULE")){
              if(s.head==="LOOP"){
                const lm0=s.frame.match(/^([a-z][a-z0-9_]*)\s+from\s+/);
                if(lm0&&!params.has(lm0[1]))locals.add(lm0[1]);}
              if(s.head==="FN"){
                const fn0=s.frame.trim().split(/\s+/)[0];
                if(!params.has(fn0))locals.add(fn0);}
            }
            scanStack.push(s.head);continue;}
          if(s.head==="END"){scanStack.pop();continue;}
          if(scanStack.some(x=>x==="FN"||x==="MODULE"))continue;
          const tm=s.frame.match(/^([a-z][a-z0-9_]*)\s*=/);
          if(["SET","LIST","RECORD"].includes(s.head)&&tm&&!params.has(tm[1]))
            locals.add(tm[1]);
        }
        const mod=currentModule();
        const hoist=!mod&&scopeStack.length===0;
        if(hoist){
          emit(`${writeVar(parts[0])} = __fn${id};`);
          emitTarget=fnDefs;
          emit(`function __fn${id}(${parts.slice(1).map(p=>`__p${id}_${p}`).join(",")}) {`);
        }else{
          const target=mod
            ?`__setf(__v[${JSON.stringify(mod)}], ${JSON.stringify(parts[0])}, `
            :`${writeVar(parts[0])} = `;
          emit(`${target}function(${parts.slice(1).map(p=>`__p${id}_${p}`).join(",")}) {`);
        }
        for(const name of locals)
          emit(`let __l${id}_${name} = ${capturedInit(name)};`);
        emit("let "+Array.from({length:24},(_,i)=>`__t${scopeStack.length+1}_${i}`).join(",")+";");
        scopeStack.push({id,params,locals,fnName:parts[0],hoist,assigned:new Set(mod||scopeStack.length?assignedTop:[...assignedTop,parts[0]])});
        blocks.push({fn:{mod,name:parts[0],hoist,id,top:!mod&&scopeStack.length===1&&blocks.length===0}});batchStack.push("FN");depth++;break;}
      case "RETURN":{
        const syncs=[];
        for(let i=blocks.length-1;i>=0;i--){const b=blocks[i];
          if(b.fn)break;
          const bv=b.loopFor?b.loopFor.batch:b.batch;
          if(bv)syncs.push(`__steps+=1024-${bv};`);}
        emit(syncs.join("")+(syncs.length?`if(__steps>${maxSteps})throw new Error("step cap exceeded");`:"")+`return ${exprJs(l.frame)};`);break;}
      case "END":{const kind=blocks.pop();
        if(kind.module)break;
        if(kind.fn){scopeStack.pop();batchStack.pop();depth--;if(kind.fn.top){assignedTop.add(kind.fn.name);if(directFns.has(kind.fn.name))definedDirect.set(kind.fn.name,kind.fn.id);}
          emit(kind.fn.hoist?"return null; }":kind.fn.mod?"return null; });":"return null; };");
          if(kind.fn.hoist)emitTarget=main;}
        else if(kind.loopFor){depth--;
          batchStack.pop();
          emit(`${kind.loopFor.cur}++; } __steps+=1024-${kind.loopFor.batch}; if(__steps>${maxSteps})throw new Error("step cap exceeded"); ${kind.loopFor.lv} = ${kind.loopFor.cur}; }`);}
        else if(kind.batch){depth--;batchStack.pop();emit(`} __steps+=1024-${kind.batch}; if(__steps>${maxSteps})throw new Error("step cap exceeded"); }`);}
        else {depth--;emit("}");}break;}
    }
  }
  const sync=[];
  for(const name of promoted){
    const cond=Object.prototype.hasOwnProperty.call(BUILTINS,name)
      ?`__g_${name}!==__b[${JSON.stringify(name)}]`:`__g_${name}!==__UNDEF`;
    sync.push(`if(${cond})__v[${JSON.stringify(name)}]=__g_${name};`);
  }
  const reset=["__out=[];__v=Object.create(null);__steps=0;__depth=0;__last=null;",
    "let "+Array.from({length:24},(_,i)=>`__t0_${i}`).join(",")+";",
    ...[...promoted].map(name=>{
      const init=Object.prototype.hasOwnProperty.call(BUILTINS,name)?`__b[${JSON.stringify(name)}]`:"__UNDEF";
      return factoryVars.has(name)?`__g_${name}=${init};`:`let __g_${name}=${init};`})];
  let body=[...fnDefs,"return function(){",...reset,...main,...sync,
    "return {output:__out,vars:__v,steps:__steps};","};"];
  // Declare only temps some expression actually uses.
  {const all=body.join("\n");
   body=body.flatMap(line=>{
     const m=line.match(/^let ((?:__t\d+_\d+,?)+);$/);
     if(!m)return [line];
     const used=m[1].split(",").filter(n=>(all.match(new RegExp("\\b"+n+"\\b","g"))||[]).length>1);
     return used.length?["let "+used.join(",")+";"]:[];});}
  const bodyText=body.join("\n")+"\n"+factoryDecls.join("\n");
  const usedHelpers=new Set();
  let scan=bodyText, grew=true;
  while(grew){grew=false;
    for(const [name] of HELPERS)
      if(!usedHelpers.has(name)&&new RegExp("\\b"+name+"\\b").test(scan)){
        usedHelpers.add(name);grew=true;
        scan+="\n"+HELPERS.find(h=>h[0]===name)[1];}}
  const builtinNames=new Set();
  for(const m of scan.matchAll(/__b\["([a-z][a-z0-9_]*)"\]/g))builtinNames.add(m[1]);
  for(const m of scan.matchAll(/__(?:getv|getvOrUndef)\("([a-z][a-z0-9_]*)"\)/g))builtinNames.add(m[1]);
  for(const m of scan.matchAll(/__chkCap\([^,]+,"([a-z][a-z0-9_]*)"\)/g))builtinNames.add(m[1]);
  const entries=[...builtinNames].filter(n=>Object.hasOwn(BUILTIN_JS_ENTRIES,n));
  const prelude=entries.some(n=>/__needList|__str|__tojson/.test(BUILTIN_JS_ENTRIES[n]))
    ?BUILTIN_JS_PRELUDE:"";
  const code=[prelude,
    "const __b={"+entries.map(n=>n+":"+BUILTIN_JS_ENTRIES[n]).join(",")+"};",
    "let __v,__depth,__steps=0,__out=[],__last=null;",
    ...HELPERS.filter(([name])=>usedHelpers.has(name)).map(([,src])=>"const "+src),
    ...factoryDecls,...body].join("\n");
  const factory=new Function(code);
  return {code,run:factory()};
}
