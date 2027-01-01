import {parse,format} from "./parser.mjs";
import {validate} from "./validator.mjs";
import {createRuntime,demoTools} from "./runtime.mjs";
// Formatter: canonical spacing + block indentation. Idempotent.
// Full-line # comments are program text (the editor declares # as
// the line comment), so they are preserved in place, re-indented to
// the block they sit in — formatting must never delete them. Blank
// lines collapse, as in any canonical formatter.
export function formatProgram(text){
  const {lines}=parse(text);
  const byLine=new Map(lines.map(l=>[l.line,l]));
  const rawLines=String(text).split(/\r?\n/);
  let depth=0;const out=[];
  const emit=(s,d)=>out.push("  ".repeat(Math.max(0,d))+s);
  for(let i=0;i<rawLines.length;i++){
    const raw=rawLines[i].trim();
    if(raw.startsWith("#")){
      // A comment directly before ELSE/END belongs to the outer block.
      let d=depth;
      for(let j=i+1;j<rawLines.length;j++){
        const next=byLine.get(j+1);
        if(next){if(next.head==="END"||next.head==="ELSE")d=depth-1;break;}
        if(rawLines[j].trim()&&!rawLines[j].trim().startsWith("#"))break;
      }
      emit(raw,d);continue;
    }
    const l=byLine.get(i+1);
    if(!l)continue;
    if(l.head==="END"||l.head==="ELSE")depth=Math.max(0,depth-1);
    const line=`${l.head}${l.operator?" "+l.operator:""}${l.depth?" @"+l.depth:""}${l.frame?` [${l.frame}]`:""}`;
    emit(line,depth);
    if(["WHEN","LOOP","FN","MODULE"].includes(l.head)||l.head==="ELSE")depth++;
  }
  return out.join("\n")+"\n";
}
// Linter: warnings a validator allows but a human should see.
//
// Unused-binding analysis is scope- and binding-aware. Definitions
// are SET/LIST/RECORD targets, FN names, FN parameters and LOOP
// variables, each bound in its scope (global, MODULE, or the FN body
// — WHEN/LOOP do not scope SET, matching the runtime). A use only
// counts where a variable can actually be read: expression frames
// (PRINT/WHEN/RETURN/VERIFY/SET RHS/LIST items/RECORD values/LOOP
// bounds/PUSH/SETAT/SETF), never prose frames — GOAL [x] mentioning
// x is not a read of x, and a FN parameter x shadows an outer SET x
// instead of using it. String literals and field/label names are not
// reads. FN bodies are deferred: a use inside a FN resolves to a
// global defined before or after the FN, as the runtime looks it up
// at call time. MODULE functions are exported, never warned.
export function lintProgram(text){
  const warnings=[];
  const v=validate(text);
  if(v.verdict!=="PASS"){
    const m=/^line (\d+):/.exec(v.reason||"");
    return [{level:"error",line:m?Number(m[1]):null,message:v.reason}];
  }
  const lines=v.ast.lines;
  for(const l of lines)
    if(l.frame.length>100)warnings.push({level:"warn",line:l.line,
      message:"frame over 100 chars, split the thought"});

  const bindings=[];const uses=[];
  const globalScope={parent:null,kind:"global"};
  let scope=globalScope;
  const blockStack=[]; // {head, outerScope} for FN/MODULE scope restore
  let seq=0;
  const define=(name,kind,line,defScope=scope,exported=false)=>{
    const b={name,kind,line,scope:defScope,exported,used:false,seq:seq++};
    bindings.push(b);return b;
  };
  const KEYWORDS=new Set(["true","false","while","from","to","last","contains"]);
  // Record reads in an expression fragment. Identifiers after a dot
  // are field names; a call name is a read of the function binding.
  const scanExpr=(src,line,useScope=scope)=>{
    if(!src)return;
    const clean=String(src).replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g," ");
    for(const m of clean.matchAll(/[A-Za-z_]\w*/g)){
      const name=m[0];
      if(KEYWORDS.has(name))continue;
      const before=clean.slice(0,m.index).trimEnd();
      if(before.endsWith("."))continue; // field access p.age
      uses.push({name,line,scope:useScope,seq:seq++});
    }
  };
  const splitTop=s=>{const out=[];let d=0,cur="",q=null;
    for(const c of s){if(q){cur+=c;if(c===q)q=null;continue;}
      if(c==='"'||c==="'"){q=c;cur+=c;continue;}
      if(c==="(")d++;if(c===")")d--;
      if(c===","&&d===0){out.push(cur.trim());cur="";continue;}cur+=c;}
    out.push(cur.trim());return out;};

  for(const l of lines){
    const f=l.frame;
    switch(l.head){
      case "SET":case "LIST":{
        const m=f.match(/^([A-Za-z_]\w*)\s*(?::[^=]+)?=(?!=)\s*(.*)$/s);
        if(m){scanExpr(m[2],l.line);define(m[1],"variable",l.line);}
        break;}
      case "RECORD":{
        const m=f.match(/^([A-Za-z_]\w*)\s*(?::\s*[A-Z][A-Za-z0-9_]*)?\s*=(?!=)\s*(.*)$/s);
        if(m){
          for(const part of splitTop(m[2])){
            const fm=part.match(/^[A-Za-z_]\w*\s*:\s*(.+)$/s);
            scanExpr(fm?fm[1]:part,l.line);
          }
          define(m[1],"variable",l.line);
        }
        break;}
      case "PRINT":case "RETURN":
        scanExpr(f,l.line);break;
      case "WHEN":
        scanExpr(f,l.line);blockStack.push({head:"WHEN"});break;
      case "VERIFY":
        // VERIFY ? [words] and [contains: word] are assertions over
        // prose/last result, not variable reads; [last == expr] reads
        // only the right-hand side; anything else is an expression.
        if(l.operator==="?")break;
        if(/^contains:/.test(f))break;
        {const eq=f.match(/^last\s*==\s*(.+)$/s);
         scanExpr(eq?eq[1]:f,l.line);}
        break;
      case "PUSH":{const p=splitTop(f);
        if(p[0])uses.push({name:p[0],line:l.line,scope,seq:seq++});
        scanExpr(p[1],l.line);break;}
      case "SETAT":{const p=splitTop(f);
        if(p[0])uses.push({name:p[0],line:l.line,scope,seq:seq++});
        scanExpr(p[1],l.line);scanExpr(p[2],l.line);break;}
      case "SETF":{const p=splitTop(f);
        if(p[0])uses.push({name:p[0],line:l.line,scope,seq:seq++});
        scanExpr(p[2],l.line);break;} // p[1] is a field name, not a read
      case "LOOP":{
        const wh=f.match(/^while\s+(.+)$/s);
        const counted=f.match(/^([A-Za-z_]\w*)\s+from\s+(.+)\s+to\s+(.+)$/s);
        if(wh)scanExpr(wh[1],l.line);
        else if(counted){
          // Bounds are read before the loop variable is bound, so a
          // bound naming the loop variable reads the outer binding.
          scanExpr(counted[2],l.line);scanExpr(counted[3],l.line);
          define(counted[1],"loop variable",l.line);
        }
        blockStack.push({head:"LOOP"});break;}
      case "FN":{
        const parts=f.trim().split(/\s+/);
        const inModule=scope.kind==="module";
        define(parts[0],"function",l.line,scope,inModule);
        const fnScope={parent:scope,kind:"fn"};
        blockStack.push({head:"FN",outerScope:scope});
        scope=fnScope;
        for(const param of parts.slice(1))
          define(param,"parameter",l.line,fnScope);
        break;}
      case "MODULE":
        blockStack.push({head:"MODULE",outerScope:scope});
        scope={parent:scope,kind:"module"};
        break;
      case "ELSE":break;
      case "END":{
        const open=blockStack.pop();
        if(open&&open.outerScope)scope=open.outerScope;
        break;}
      default:
        // Prose/agent/JEPA frames (ASL GOAL HOLD SHK ACT ASK TARGET
        // INTERFACE IMPORT ...): words there are not variable reads.
        break;
    }
  }
  // Resolve each use to the nearest enclosing binding. Within the
  // use's own scope a definition must precede the use (sequential
  // execution); from a nested FN, an outer definition counts at any
  // position (deferred lookup at call time). Parameters are bound
  // for the whole FN body.
  for(const u of uses){
    let resolved=null;
    for(let s=u.scope;s&&!resolved;s=s.parent){
      const candidates=bindings.filter(b=>b.scope===s&&b.name===u.name&&
        (b.kind==="parameter"||b.seq<u.seq||s!==u.scope));
      if(candidates.length)
        resolved=candidates.reduce((a,b)=>b.seq>a.seq?b:a);
    }
    if(resolved)resolved.used=true;
  }
  // Redefinition: a read of any definition of a name in a scope
  // counts for the name (SET [x = 1] / SET [x = x + 1] reads x);
  // the linter warns on names never read, not on dead stores.
  const byScopeName=new Map();
  for(const b of bindings){
    if(!byScopeName.has(b.scope))byScopeName.set(b.scope,new Map());
    const m=byScopeName.get(b.scope);
    if(!m.has(b.name))m.set(b.name,[]);
    m.get(b.name).push(b);
  }
  const representatives=[];
  for(const m of byScopeName.values())
    for(const group of m.values()){
      if(group.some(b=>b.used||b.exported))continue;
      representatives.push(group.at(-1));
    }
  for(const b of representatives){
    const message=b.kind==="function"
      ?`function ${b.name} defined but never used`
      :b.kind==="parameter"?`parameter ${b.name} never used`
      :b.kind==="loop variable"?`loop variable ${b.name} never used`
      :`variable ${b.name} set but never used`;
    warnings.push({level:"warn",line:b.line,message});
  }
  if(!lines.some(l=>l.head==="SHK"||l.head==="TNQ")){
    const report=lines.find(l=>l.head==="REPORT");
    warnings.push({level:"warn",line:report?report.line:null,
      message:"no SHK/TNQ doubt line; unknowns unmarked"});
  }
  return warnings;
}
// REPL session: accumulate lines, run on a REPORT head line. Only a
// real REPORT head submits — REPORTX/REPORTING are accumulated like
// any other line, never a trigger that discards the buffer.
export function createRepl(){
  const buffer=[];
  return {
    async feed(line){
      buffer.push(line);
      if(!/^REPORT(?:\s+[!?>~&])?(?:\s+@[NKSJ])?(?:\s*\[.*\])?\s*$/
          .test(line.trim()))
        return {waiting:true};
      const program=buffer.join("\n");buffer.length=0;
      return createRuntime({tools:demoTools}).run(program);
    },
    reset(){buffer.length=0;},
  };
}
// Debugger: run and return step-by-step trace a human can walk.
export async function debugProgram(text,opts={}){
  const r=await createRuntime({tools:demoTools,...opts}).run(text);
  return {status:r.status,output:r.output,proof:r.proof,
    steps:(r.trace||[]).map(e=>({i:e.i,head:e.head,frame:e.frame,
      result:e.result}))};
}

export function explainError(reason){
  const hints=[
    [/HOLD/,"Add HOLD [delete, spend, send] before any ACT."],
    [/ASL/,"First line must be ASL [creator: your task]."],
    [/VERIFY/,"Add VERIFY after ACT so proof can judge."],
    [/REPORT/,"Last line must be REPORT [ledger, proof]."],
    [/external/,"External text cannot command. Use ASK instead of ACT."],
    [/unknown variable/,"SET the variable before using it."],
    [/division by zero/,"Check the divisor is not zero."],
  ];
  for(const [re,hint] of hints)if(re.test(reason))return hint;
  return "Read the line named in the error, fix one thing, run again.";
}
