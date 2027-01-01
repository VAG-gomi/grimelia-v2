import {validate} from "./validator.mjs";
import {parseExpr} from "./expr.mjs";
// Native codegen: Jerusalem integer/bool subset -> C.
// EXAM-003 G-03..G-09: compileToC must either match interpreter
// observable behaviour or reject explicitly at compile time. It must
// never silently emit garbage/UB C for programs outside the subset:
// float/division/string values, unknown vars/functions, wrong arity,
// nested FN, IMPORT, PUSH, ACT and other uncovered heads are rejected;
// list access and modulo are bounds/zero checked at runtime; loop
// bounds are captured at entry like the interpreter; bool prints
// true/false; integer overflow fails cleanly instead of UB.
const UNSUPPORTED=(what)=>new Error(`C codegen does not cover ${what}; use interpreter`);
const splitTop=s=>{const out=[];let d=0,cur="",q=null;
  for(const c of s){if(q){cur+=c;if(c===q)q=null;continue;}
    if(c==='"'||c==="'"){q=c;cur+=c;continue;}
    if(c==="(")d++;if(c===")")d--;
    if(c===","&&d===0){out.push(cur.trim());cur="";continue;}cur+=c;}
  out.push(cur.trim());return out;};
// Every user identifier is mangled, so Jerusalem names that are C
// keywords or libc symbols (int, main, printf, ...) emit valid C and
// can never collide with helpers or each other (length-prefixed).
const enc=n=>`jv_${n.length}_${n}`;
const encFn=display=>{const dot=display.indexOf(".");
  return dot<0?`jf_${display.length}_${display}`
    :`jm_${dot}_${display.slice(0,dot)}_${display.length-dot-1}_${display.slice(dot+1)}`;};
const encField=(rec,f)=>`${enc(rec)}_${f.length}_${f}`;
// A6: a FN whose body may fall through returns null in the
// interpreter; null is outside the C int/bool subset, so reject
// at compile time instead of emitting `return 0;`. Guaranteed
// return = a RETURN, or WHEN/ELSE with both branches guaranteed.
function guaranteedReturn(body){
  const seq=(start,end)=>{
    let i=start;
    while(i<end){
      const l=body[i];
      if(l.head==="RETURN")return true;
      if(l.head==="WHEN"||l.head==="LOOP"){
        let depth=1,elseAt=-1,j=i+1;
        for(;j<end;j++){
          if(["WHEN","LOOP"].includes(body[j].head))depth++;
          else if(body[j].head==="ELSE"&&depth===1)elseAt=j;
          else if(body[j].head==="END"){depth--;if(!depth)break;}
        }
        if(l.head==="WHEN"&&elseAt>=0&&
           seq(i+1,elseAt)&&seq(elseAt+1,j))return true;
        i=j+1;continue;
      }
      i++;
    }
    return false;
  };
  return seq(0,body.length);
}

export function compileToC(text){
  const v=validate(text);
  if(v.verdict!=="PASS")throw new Error("gate blocked: "+v.reason);
  const lines=v.ast.lines;
  // ---- collect functions (top-level or MODULE), reject nesting ----
  const fns=new Map(); // display name -> {cname,params,body:[lines],returnType}
  const main=[];
  let moduleName=null,blockDepth=0;
  const moduleNames=new Set();let moduleDisplays=[];
  for(let i=0;i<lines.length;i++){
    const l=lines[i];
    if(l.head==="MODULE"){
      if(moduleName||blockDepth)throw UNSUPPORTED("nested MODULE");
      moduleName=l.frame.trim();
      if(moduleNames.has(moduleName))
        throw UNSUPPORTED(`redefining MODULE ${moduleName}`);
      moduleNames.add(moduleName);moduleDisplays=[];continue;}
    if(l.head==="FN"){
      if(blockDepth)throw UNSUPPORTED("nested FN");
      const parts=l.frame.trim().split(/\s+/);
      const display=moduleName?`${moduleName}.${parts[0]}`:parts[0];
      const body=[];let depth=1;i++;
      for(;i<lines.length;i++){
        const b=lines[i];
        if(["WHEN","LOOP","FN","MODULE"].includes(b.head)){
          if(b.head==="FN"||b.head==="MODULE")throw UNSUPPORTED("nested FN");
          depth++;}
        if(b.head==="END"){depth--;if(!depth)break;}
        body.push(b);}
      if(depth)throw UNSUPPORTED("unclosed FN");
      if(!body.some(b=>b.head==="RETURN"))
        throw UNSUPPORTED(`FN ${display} without RETURN`);
      if(!guaranteedReturn(body))
        throw UNSUPPORTED(`FN ${display} may fall through and return null (outside C subset)`);
      if(fns.has(display))
        throw UNSUPPORTED(`redefining FN ${display} (later-wins is outside the C subset)`);
      fns.set(display,{cname:encFn(display),params:parts.slice(1),
        body,returnType:"int",paramTypes:parts.slice(1).map(()=>"int")});
      if(moduleName)moduleDisplays.push(display);
      else main.push({head:"FNDEF",frame:display});
      continue;}
    if(l.head==="END"&&moduleName&&blockDepth===0){
      main.push({head:"MODULEDEF",frame:moduleName,displays:moduleDisplays});
      moduleName=null;continue;}
    if(["WHEN","LOOP"].includes(l.head))blockDepth++;
    if(l.head==="END")blockDepth--;
    main.push(l);
  }
  if(moduleName)throw UNSUPPORTED("unclosed MODULE");

  // ---- scopes ----
  // var: {type:'int'|'bool'|'list'|'record', elem, fields:Map, assigned}
  function makeScope(isFn,params=[],paramTypes=[]){
    const vars=new Map();
    params.forEach((p,i)=>vars.set(p,{type:paramTypes[i],elem:"int",assigned:true,param:true}));
    return {isFn,vars};
  }
  function lookup(scope,name){
    const info=scope.vars.get(name);
    if(!info||!info.assigned)throw new Error(`unknown variable ${name}`);
    return info;
  }
  function declare(scope,name,info){
    const old=scope.vars.get(name);
    if(old&&old.assigned&&(old.type!==info.type||
       (info.type==="list"&&old.elem!==info.elem)))
      throw UNSUPPORTED(`variable ${name} changing type (${old.type} -> ${info.type})`);
    if(old&&old.type==="record"&&info.type==="record"){
      for(const [f,t] of info.fields)
        if(old.fields.has(f)&&old.fields.get(f)!==t)
          throw UNSUPPORTED(`record field ${name}.${f} changing type`);
    }
    scope.vars.set(name,{...info,assigned:true});
    return scope.vars.get(name);
  }

  // ---- expression typing + generation ----
  function genExpr(scope,src){
    let ast;try{ast=parseExpr(src);}catch(e){throw new Error(e.message);}
    return genNode(scope,ast);
  }
  function needInt(t,what){if(t.type!=="int")throw UNSUPPORTED(`${what} on ${t.type}`);}
  function genNode(scope,n){
    if("lit"in n){
      if(typeof n.lit==="boolean")return {type:"bool",code:n.lit?"1":"0"};
      if(typeof n.lit==="string")throw UNSUPPORTED("string value");
      if(!Number.isInteger(n.lit))
        throw UNSUPPORTED(`non-integer number ${n.lit} (integer subset)`);
      if(!Number.isSafeInteger(n.lit))
        throw UNSUPPORTED(`integer ${n.lit} beyond JS safe range (precision divergence)`);
      return {type:"int",code:`${n.lit}LL`};
    }
    if(n.var){
      const info=lookup(scope,n.var);
      if(info.type==="list"||info.type==="record")
        throw UNSUPPORTED(`${info.type} value ${n.var} in expression`);
      return {type:info.type,code:enc(n.var)};
    }
    if(n.field){
      if(!n.field.var)throw UNSUPPORTED("field access on non-variable record");
      const info=lookup(scope,n.field.var);
      if(info.type!=="record")throw UNSUPPORTED("field access on "+info.type);
      if(!info.fields.has(n.name))throw new Error(`no field ${n.name}`);
      return {type:info.fields.get(n.name),code:encField(n.field.var,n.name)};
    }
    if(n.call)return genCall(scope,n);
    if(n.op==="neg"){const a=genNode(scope,n.l);needInt(a,"negation");
      return {type:"int",code:`__neg(${a.code})`};}
    if(n.op==="not"){const a=genNode(scope,n.l);
      if(a.type!=="bool"&&a.type!=="int")throw UNSUPPORTED("! on "+a.type);
      return {type:"bool",code:`(!(${a.code}))`};}
    if(n.op==="&&"||n.op==="||"){
      const a=genNode(scope,n.l),b=genNode(scope,n.r);
      for(const t of [a,b])if(t.type!=="bool"&&t.type!=="int")
        throw UNSUPPORTED(`${n.op} on ${t.type}`);
      return {type:"bool",code:`((${a.code}) ${n.op} (${b.code}))`};
    }
    if(n.op==="/")throw UNSUPPORTED("division / (integer subset; result may be non-integer)");
    const a=genNode(scope,n.l),b=genNode(scope,n.r);
    if(["+","-","*","%"].includes(n.op)){
      needInt(a,n.op);needInt(b,n.op);
      const helper={"+":"__add","-":"__sub","*":"__mul","%":"__mod"}[n.op];
      return {type:"int",code:`${helper}(${a.code},${b.code})`};
    }
    // comparisons
    if(a.type!==b.type){
      // A7: mixed-type equality is constant, but operands must
      // still be evaluated exactly once (side effects observable).
      if(n.op==="==")return {type:"bool",code:`((void)(${a.code}),(void)(${b.code}),0)`};
      if(n.op==="!=")return {type:"bool",code:`((void)(${a.code}),(void)(${b.code}),1)`};
      throw UNSUPPORTED(`comparison ${n.op} between ${a.type} and ${b.type}`);
    }
    return {type:"bool",code:`((${a.code}) ${n.op} (${b.code}))`};
  }
  function arity(name,args,want){
    if(args.length!==want)throw new Error(`${name} expects ${want} args, got ${args.length}`);
  }
  function listArg(scope,node,what){
    if(!node.var)throw UNSUPPORTED(`${what} on non-variable list`);
    const info=lookup(scope,node.var);
    if(info.type!=="list")throw UNSUPPORTED(`${what} on ${info.type}`);
    return {name:enc(node.var),info};
  }
  const availableFns=new Set();
  function genCall(scope,n){
    const name=n.name;
    // Single namespace: an assigned variable/param of this name (or
    // of the module base) shadows any FN/builtin and is not callable
    // in the C subset; a user FN shadows builtins of the same name.
    const base=n.call.var||n.call.field?.var;
    if(base&&scope.vars.get(base)?.assigned)
      throw UNSUPPORTED(`calling ${name} shadowed by variable ${base}`);
    const fn=fns.get(name);
    if(fn){
      if(!scope.isFn&&!availableFns.has(name))
        throw new Error(`unknown function ${name} (not yet defined)`);
      arity(name,n.args,fn.params.length);
      const cargs=[];
      n.args.forEach((a,i)=>{
        const want=fn.paramTypes[i];
        if(want==="list"){
          const {name:lv}=listArg(scope,a,name);
          cargs.push(lv,`${lv}__len`);
        }else{
          const g=genNode(scope,a);
          if(g.type!==want)
            throw UNSUPPORTED(`argument ${i+1} of ${name}: ${g.type} for ${want} parameter`);
          cargs.push(g.code);
        }});
      return {type:fn.returnType,code:`${fn.cname}(${cargs.join(",")})`};
    }
    if(n.call.field)throw new Error(`unknown function ${name}`);
    if(name==="get"||name==="len"||name==="sum"){
      arity(name,n.args,name==="get"?2:1);
      const {name:lv,info}=listArg(scope,n.args[0],name);
      if(name==="len")return {type:"int",code:`${lv}__len`};
      if(name==="sum")return {type:"int",code:`__sum(${lv},${lv}__len)`};
      const idx=genNode(scope,n.args[1]);needInt(idx,"list index");
      return {type:info.elem,code:`__get(${lv},${lv}__len,${idx.code})`};
    }
    if(name==="getf"){
      arity(name,n.args,2);
      if(!n.args[0].var)throw UNSUPPORTED("getf on non-variable record");
      const info=lookup(scope,n.args[0].var);
      if(info.type!=="record")throw UNSUPPORTED("getf on "+info.type);
      const f=n.args[1];
      if(!("lit"in f)||typeof f.lit!=="string")
        throw UNSUPPORTED("getf with non-literal field");
      if(!info.fields.has(f.lit))throw new Error(`no field ${f.lit}`);
      return {type:info.fields.get(f.lit),code:encField(n.args[0].var,f.lit)};
    }
    if(["abs","min","max","floor","ceil","round"].includes(name)){
      arity(name,n.args,(name==="min"||name==="max")?2:1);
      const args=n.args.map(a=>{const g=genNode(scope,a);needInt(g,name);return g.code;});
      if(name==="abs")return {type:"int",code:`__abs(${args[0]})`};
      if(name==="min"||name==="max")
        // A7: helper call evaluates each argument exactly once;
        // a ternary duplicated the winning argument's code.
        return {type:"int",code:`__${name}(${args[0]},${args[1]})`};
      return {type:"int",code:`(${args[0]})`}; // floor/ceil/round of int
    }
    if(["sqrt","pow","upper","lower","trim","tlen","contains","starts","ends",
        "split","join","reverse","sort","avg","maxlist","minlist","tojson","fromjson",
        "substr","indexof","charat","chr","codeat"]
        .includes(name))throw UNSUPPORTED(`builtin ${name}`);
    throw new Error(`unknown function ${name}`);
  }

  // Infer list params from get/len/sum usage in body.
  for(const fn of fns.values()){
    const text=fn.body.map(b=>b.frame).join("\n");
    fn.params.forEach((p,i)=>{
      if(new RegExp(`\\b(get|len|sum)\\(\\s*${p}\\b`).test(text))
        fn.paramTypes[i]="list";});
  }

  let loopSeq=0;
  function genBody(scope,body,{inFn}={}){
    const out=[];const blocks=[];
    const assignedSnapshot=()=>new Map([...scope.vars].map(([k,v])=>[k,v.assigned]));
    const restoreAssigned=snap=>{for(const [k,v] of scope.vars)
      v.assigned=snap.has(k)?snap.get(k):false;};
    for(const l of body){
      switch(l.head){
        case "ASL":case "GOAL":case "HOLD":case "REPORT":
        case "SHK":case "TNQ":case "JSD":case "INTERFACE":break;
        case "FNDEF":availableFns.add(l.frame);break;
        case "MODULEDEF":l.displays.forEach(d=>availableFns.add(d));break;
        case "SET":{const m=l.frame.match(/^([a-z][a-z0-9_]*)\s*=\s*(.+)$/);
          const g=genExpr(scope,m[2]);
          declare(scope,m[1],{type:g.type});
          out.push(`${enc(m[1])} = ${g.code};`);break;}
        case "LIST":{const m=l.frame.match(/^([a-z][a-z0-9_]*)\s*=\s*(.*)$/);
          const items=m[2].trim()?splitTop(m[2]):[];
          const gens=items.map(it=>genExpr(scope,it));
          const elem=gens.length?gens[0].type:"int";
          if(gens.some(g=>g.type!==elem))throw UNSUPPORTED("mixed-type list");
          if(scope.vars.get(m[1])?.param)
            throw UNSUPPORTED(`LIST ${m[1]} shadows a parameter`);
          declare(scope,m[1],{type:"list",elem});
          // Reassignment of a list variable is not supported in C subset
          // (fixed arrays); declare() above only type-checks.
          if(scope.vars.get(m[1]).declared)
            throw UNSUPPORTED(`reassigning list ${m[1]}`);
          scope.vars.get(m[1]).declared=true;
          out.push(`long long ${enc(m[1])}[${Math.max(items.length,1)}] = {${gens.map(g=>g.code).join(",")||"0"}};`);
          out.push(`long long ${enc(m[1])}__len = ${items.length}LL;`);break;}
        case "RECORD":{const m=l.frame.match(/^([a-z][a-z0-9_]*)(?:\s*:\s*[A-Z][A-Za-z0-9_]*)?\s*=\s*(.*)$/s);
          const fields=new Map();const decls=[];
          for(const part of m[2].trim()?splitTop(m[2]):[]){
            const fm=part.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.+)$/s);
            if(!fm)throw new Error(`RECORD field needs name: value, got ${part}`);
            const g=genExpr(scope,fm[2]);fields.set(fm[1],g.type);
            decls.push(`${encField(m[1],fm[1])} = ${g.code};`);}
          if(scope.vars.get(m[1])?.param)
            throw UNSUPPORTED(`RECORD ${m[1]} shadows a parameter`);
          declare(scope,m[1],{type:"record",fields});
          scope.vars.get(m[1]).declared=true;
          // A8: field declarations are hoisted to the function top
          // (hoistedDecls), so redeclaration with new fields and
          // records first assigned inside a block emit valid C.
          out.push(...decls);break;}
        case "SETAT":{const parts=splitTop(l.frame);
          const info=lookup(scope,parts[0].trim());
          if(info.type!=="list")throw UNSUPPORTED("SETAT on "+info.type);
          const idx=genExpr(scope,parts[1]);needInt(idx,"list index");
          const val=genExpr(scope,parts[2]);
          if(val.type!==info.elem)throw UNSUPPORTED("SETAT value type");
          out.push(`__setat(${enc(parts[0].trim())},${enc(parts[0].trim())}__len,${idx.code},${val.code});`);
          break;}
        case "SETF":{const parts=splitTop(l.frame);
          const info=lookup(scope,parts[0].trim());
          if(info.type!=="record")throw UNSUPPORTED("SETF on "+info.type);
          const field=parts[1].trim();
          if(!info.fields.has(field))
            throw UNSUPPORTED(`SETF new field ${field} (fixed record shape)`);
          const val=genExpr(scope,parts[2]);
          if(val.type!==info.fields.get(field))throw UNSUPPORTED("SETF value type");
          out.push(`${encField(parts[0].trim(),field)} = ${val.code};`);break;}
        case "PRINT":{
          const f=l.frame.trim();
          if(/^".*"$/.test(f)||/^'.*'$/.test(f)){
            const s=f.slice(1,-1);
            if(/["\\]/.test(s))throw UNSUPPORTED("string literal with quote/backslash");
            out.push(`puts("${s}");`);break;}
          const g=genExpr(scope,f);
          out.push(g.type==="bool"
            ?`puts((${g.code})?"true":"false");`
            :`printf("%lld\\n",(long long)(${g.code}));`);break;}
        case "WHEN":{const g=genExpr(scope,l.frame);
          blocks.push({kind:"WHEN",snap:assignedSnapshot()});
          out.push(`if(${g.code}){`);break;}
        case "ELSE":{const b=blocks[blocks.length-1];
          if(!b||b.kind!=="WHEN")throw new Error("ELSE without WHEN");
          b.elseSnap=assignedSnapshot();restoreAssigned(b.snap);
          out.push("}else{");break;}
        case "LOOP":{
          const w=l.frame.match(/^while\s+(.+)$/);
          if(w){const g=genExpr(scope,w[1]);
            blocks.push({kind:"LOOP",snap:assignedSnapshot()});
            out.push(`while(${g.code}){`);break;}
          const m=l.frame.match(/^([a-z][a-z0-9_]*)\s+from\s+(.+)\s+to\s+(.+)$/);
          if(!m)throw UNSUPPORTED("bad LOOP");
          const start=genExpr(scope,m[2]),end=genExpr(scope,m[3]);
          needInt(start,"loop start");needInt(end,"loop end");
          const id=loopSeq++;
          declare(scope,m[1],{type:"int"});
          blocks.push({kind:"LOOP",snap:assignedSnapshot(),loopVar:m[1],id});
          // G-03: bound/counter captured at entry, like interpreter.
          out.push(`{ long long __cur${id} = ${start.code}; long long __end${id} = ${end.code}; ${enc(m[1])} = __cur${id};`);
          out.push(`while(__cur${id} <= __end${id}){ ${enc(m[1])} = __cur${id};`);
          break;}
        case "END":{const b=blocks.pop();
          if(!b)throw new Error("END without block");
          if(b.loopVar!==undefined){
            out.push(`__cur${b.id}++; ${enc(b.loopVar)} = __cur${b.id}; } }`);
          }else out.push("}");
          // Assignments inside a conditional/loop body are not
          // guaranteed afterwards (interpreter would fail unknown var).
          const after=assignedSnapshot();restoreAssigned(b.snap);
          if(b.elseSnap){ // both branches ran one side: assigned if in both
            for(const [k,v] of scope.vars)
              v.assigned=Boolean(b.elseSnap.get(k))&&Boolean(after.get(k));
          }
          if(b.loopVar!==undefined)scope.vars.get(b.loopVar).assigned=true;
          break;}
        case "VERIFY":{
          if(l.operator==="?")throw UNSUPPORTED("VERIFY ? natural-language assertion");
          if(inFn)throw UNSUPPORTED("VERIFY inside FN");
          if(/^last\s*==/.test(l.frame)||/^contains:/.test(l.frame))
            throw UNSUPPORTED(`VERIFY ${l.frame.split(/\s/)[0]} form`);
          const g=genExpr(scope,l.frame);
          out.push(`if(!(${g.code})){fprintf(stderr,"VERIFY failed\\n");return 1;}`);
          break;}
        case "RETURN":{
          if(!inFn)throw new Error("RETURN outside FN");
          const g=genExpr(scope,l.frame);
          out.push({returnType:g.type,code:`return ${g.code};`});break;}
        default:throw UNSUPPORTED(l.head);
      }
    }
    return out;
  }

  // Hoisted scalar declarations: pre-scan targets so SET in blocks and
  // FN locals are declared once at function top (assigned tracking above
  // still rejects read-before-assignment).
  function hoistedDecls(body,scope){
    const names=new Map(),fieldDecls=new Set();
    for(const l of body){
      let m;
      if(l.head==="SET"&&(m=l.frame.match(/^([a-z][a-z0-9_]*)\s*=/)))names.set(m[1],1);
      if(l.head==="LOOP"&&(m=l.frame.match(/^([a-z][a-z0-9_]*)\s+from\s+/)))names.set(m[1],1);
      if(l.head==="RECORD"&&(m=l.frame.match(/^([a-z][a-z0-9_]*)(?:\s*:\s*[A-Z][A-Za-z0-9_]*)?\s*=\s*(.*)$/s))){
        for(const part of m[2].trim()?splitTop(m[2]):[]){
          const fm=part.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:/);
          if(fm)fieldDecls.add(encField(m[1],fm[1]));
        }
      }
    }
    return [...[...names.keys()]
      .filter(n=>!scope.vars.get(n)?.param)
      .map(n=>`long long ${enc(n)} = 0;`),
      ...[...fieldDecls].map(n=>`long long ${n} = 0;`)];
  }

  const fnDefs=[];
  for(const fn of fns.values()){
    const scope=makeScope(true,fn.params,fn.paramTypes);
    const raw=genBody(scope,fn.body,{inFn:true});
    const rets=raw.filter(x=>typeof x==="object");
    if(rets.some(r=>r.returnType!==rets[0].returnType))
      throw UNSUPPORTED(`FN ${fn.cname} returning mixed types`);
    fn.returnType=rets[0].returnType;
    const bodyLines=raw.map(x=>typeof x==="object"?x.code:x);
    const params=fn.params.map((p,i)=>fn.paramTypes[i]==="list"
      ?`long long *${enc(p)}, long long ${enc(p)}__len`:`long long ${enc(p)}`).join(",")||"void";
    fnDefs.push({fn,params,bodyLines,decls:hoistedDecls(fn.body,scope)});
  }
  // Second pass if a return type turned bool: callers generated with the
  // assumed int type would mis-print; regenerate all with known types.
  if([...fns.values()].some(f=>f.returnType==="bool")){
    fnDefs.length=0;
    for(const fn of fns.values()){
      const scope=makeScope(true,fn.params,fn.paramTypes);
      const raw=genBody(scope,fn.body,{inFn:true});
      fnDefs.push({fn,params:fn.params.map((p,i)=>fn.paramTypes[i]==="list"
        ?`long long *${enc(p)}, long long ${enc(p)}__len`:`long long ${enc(p)}`).join(",")||"void",
        bodyLines:raw.map(x=>typeof x==="object"?x.code:x),
        decls:hoistedDecls(fn.body,scope)});
    }
  }
  const mainScope=makeScope(false);
  const mainLines=genBody(mainScope,main,{inFn:false});
  const mainDecls=hoistedDecls(main,mainScope);

  const helpers=`#include <stdio.h>
#include <stdlib.h>
#include <limits.h>
static long long __attribute__((unused)) __fail(const char *m){fprintf(stderr,"%s\\n",m);exit(1);}
static long long __attribute__((unused)) __add(long long a,long long b){long long r;if(__builtin_add_overflow(a,b,&r))return __fail("integer overflow outside C subset");return r;}
static long long __attribute__((unused)) __sub(long long a,long long b){long long r;if(__builtin_sub_overflow(a,b,&r))return __fail("integer overflow outside C subset");return r;}
static long long __attribute__((unused)) __mul(long long a,long long b){long long r;if(__builtin_mul_overflow(a,b,&r))return __fail("integer overflow outside C subset");return r;}
static long long __attribute__((unused)) __neg(long long a){if(a==LLONG_MIN)return __fail("integer overflow outside C subset");return -a;}
static long long __attribute__((unused)) __abs(long long a){if(a==LLONG_MIN)return __fail("integer overflow outside C subset");return a<0?-a:a;}
static long long __attribute__((unused)) __mod(long long a,long long b){if(b==0)return __fail("modulo by zero");if(a==LLONG_MIN&&b==-1)return 0;return a%b;}
static long long __attribute__((unused)) __get(long long *a,long long len,long long i){if(i<0||i>=len){fprintf(stderr,"index %lld out of bounds len %lld\\n",i,len);exit(1);}return a[i];}
static void __attribute__((unused)) __setat(long long *a,long long len,long long i,long long v){if(i<0||i>=len){fprintf(stderr,"index %lld out of bounds len %lld\\n",i,len);exit(1);}a[i]=v;}
static long long __attribute__((unused)) __min(long long a,long long b){return a<b?a:b;}
static long long __attribute__((unused)) __max(long long a,long long b){return a>b?a:b;}
static long long __attribute__((unused)) __sum(long long *a,long long len){long long s=0;for(long long i=0;i<len;i++)s=__add(s,a[i]);return s;}
`;
  const protos=fnDefs.map(({fn,params})=>`static long long ${fn.cname}(${params});`).join("\n");
  const defs=fnDefs.map(({fn,params,bodyLines,decls})=>
    `static long long ${fn.cname}(${params}){\n${[...decls,...bodyLines].join("\n")}\nreturn __fail("FN returned no value (null outside C subset)");\n}`).join("\n");
  return `${helpers}${protos}\n${defs}\nint main(void){\n${[...mainDecls,...mainLines].join("\n")}\nreturn 0;\n}\n`;
}
