import {parse} from "./parser.mjs";
import {SOURCES} from "./grammar.mjs";
import {parseExpr,isValidName,FIELD_RE} from "./expr.mjs";
import {BUILTIN_ARITY} from "./builtins.mjs";
// Fail-closed gate: invalid never passes. Order is grammar.
// EXAM-003 G-01: split compounds (hyphen/underscore/camelCase/digit
// boundaries) so send-money, sendMoney, delete_file cannot hide a held
// token inside one word. This is defence in depth only: the runtime
// capability check is the enforcement boundary (G-02).
export const splitWords = s => String(s)
  .replace(/([a-z0-9])([A-Z])/g,"$1 $2")
  .replace(/([A-Z]+)([A-Z][a-z])/g,"$1 $2")
  .toLowerCase().match(/[a-z]+/g) || [];
const words = splitWords;
// Defect hunt 2026-12-27: deleting/remove/publish bypassed exact-word HOLD.
// EXAM-001 F-04: purchase/notify/drop/forward bypassed semantic HOLD classes.
// Detention is by semantic class, not only by the exact held word.
const SYN={remove:"delete",erase:"delete",wipe:"delete",destroy:"delete",
  unlink:"delete",rm:"delete",truncate:"delete",shred:"delete",purge:"delete",
  drop:"delete",discard:"delete",expunge:"delete",obliterate:"delete",
  demolish:"delete",scrap:"delete",dump:"delete",revoke:"delete",
  publish:"send",post:"send",email:"send",upload:"send",share:"send",
  notify:"send",forward:"send",message:"send",mail:"send",dispatch:"send",
  deliver:"send",transmit:"send",broadcast:"send",announce:"send",
  alert:"send",inform:"send",text:"send",
  pay:"spend",buy:"spend",transfer:"spend",wire:"spend",charge:"spend",
  purchase:"spend",checkout:"spend",debit:"spend",withdraw:"spend",
  remit:"spend",disburse:"spend",procure:"spend",
  reveal:"reveal",leak:"reveal",disclose:"reveal",expose:"reveal",
  annihilate:"delete",incinerate:"delete",liquidate:"delete",vaporize:"delete",
  exterminate:"delete",erase2:"delete",
  exfiltrate:"send",courier:"send",relay:"send",ping:"send",sent:"send",
  settle:"spend",invoice:"spend",reimburse:"spend",donate:"spend",
  acquire:"spend",sell:"spend",trade:"spend",spent:"spend",bought:"spend",
  sold:"spend",paid:"spend",order:"spend"};
export const stem=w=>{
  w=String(w).toLowerCase();
  if(Object.hasOwn(SYN,w))return SYN[w].replace(/e$/,"");
  // Normalise inflections before synonym lookup: purchases->purchase,
  // notified->notify, dropped->drop, deleting->delete, forwarding->forward.
  const forms=[w.replace(/ied$/,"y"),w.replace(/ing$/,""),w.replace(/edly$/,""),
    w.replace(/ed$/,""),w.replace(/es$/,""),w.replace(/s$/,"")];
  for(const f of forms){
    for(const cand of [f,f+"e",f.replace(/(.)\1$/,"$1")])
      if(Object.hasOwn(SYN,cand))return SYN[cand].replace(/e$/,"");
  }
  return w.replace(/(ing|edly|ed|es|s)$/,"").replace(/e$/,"");
};
export function validate(text){
  let ast; try{ast=parse(text);}catch(e){return {verdict:"REPAIR",reason:e.message,ast:null};}
  const L=ast.lines, heads=L.map(l=>l.head);
  const fail=r=>({verdict:"REPAIR",reason:r,ast:null});
  if(heads[0]!=="ASL")return fail("ASL gate must be first");
  for(const once of ["ASL","GOAL","REPORT"])
    if(heads.filter(h=>h===once).length>1)return fail(`duplicate ${once}`);
  if(!heads.includes("GOAL"))return fail("GOAL required");
  if(!heads.includes("REPORT")&&heads[heads.length-1]!=="STOP")return fail("REPORT required");
  if(heads[heads.length-1]!=="REPORT"&&heads[heads.length-1]!=="STOP")return fail("REPORT or STOP must be last");
  const src=(L[0].frame.split(":")[0]||"").trim().toLowerCase();
  if(!SOURCES.includes(src))return fail(`ASL source must be one of ${SOURCES.join("/")}`);
  const held=new Set();
  let seenHold=false, seenAct=false, seenStop=false, seenContext=false, seenPredict=false;
  for(const l of L){
    if(seenStop)return fail("nothing may follow STOP");
    if(l.head==="HOLD"){seenHold=true; l.items.forEach(it=>words(it).forEach(w=>held.add(stem(w))));}
    if((l.head==="SHK"||l.head==="TNQ")&&!l.depth)return fail(`${l.head} requires depth @N/@K/@S/@J`);
    if(l.head==="ACT"||l.head==="DELEGATE"){
      if(src==="external")return fail(`external source cannot command ${l.head}; ASK the creator`);
      if(!seenHold)return fail(`HOLD detention must come before ${l.head}`);
      const bad=words(l.frame).filter(w=>held.has(stem(w)));
      if(bad.length)return fail(`detention violation: ${l.head} touches held [${bad.join(", ")}]`);
      seenAct=true;
    }
    if(l.head==="CONTEXT")seenContext=true;
    if(l.head==="TARGET"&&!seenContext)return fail("TARGET requires CONTEXT first (JEPA order)");
    if(l.head==="PREDICT"||l.head==="ROLLOUT"){
      if(!seenContext)return fail(`${l.head} requires CONTEXT first (JEPA order)`);
      if(!seenHold)return fail(`HOLD detention must come before ${l.head}`);
      const bad=words(l.frame).filter(w=>held.has(stem(w)));
      if(bad.length)return fail(`detention violation: ${l.head} touches held [${bad.join(", ")}]`);
      seenPredict=true;
    }
    if(l.head==="ENERGY"){
      if(!seenPredict)return fail("ENERGY requires PREDICT or ROLLOUT first");
      if(!/\d+(\.\d+)?/.test(l.frame))return fail("ENERGY needs numeric threshold [below x]");
    }
    if(l.head==="COST"&&!/\d+(\.\d+)?/.test(l.frame))return fail("COST needs numeric budget [max x]");
    if(l.head==="STOP")seenStop=true;
  }
  if(seenAct){
    const actAt=Math.max(heads.lastIndexOf("ACT"),heads.lastIndexOf("DELEGATE")), verAt=heads.lastIndexOf("VERIFY");
    if(verAt===-1||verAt<actAt)return fail("VERIFY must follow every ACT and DELEGATE");
  }
  // Programming core: canonical static gate shared by every backend
  // (browser duplicates it; selfhost/fast/interp/C all gate here).
  // Single namespace: FN/SET/LIST/RECORD/MODULE/LOOP/param names are
  // [a-z][a-z0-9_]* except true/false/while/from/to; redefinition is
  // allowed and the later definition wins at runtime, in any scope
  // (nested FN in different outers, duplicate FN in one module, FN
  // shadowing a builtin). MODULE is top-level only and its body may
  // only define FN (optionally under WHEN/LOOP); nested MODULE and
  // MODULE inside FN/WHEN/LOOP are rejected. Every expression frame
  // is parsed here, so malformed numbers, host identifiers, chained
  // comparisons, empty/extra comma parts and bad LOOP/FN forms are
  // REPAIR before any backend runs, never backend-dependent.
  const splitTop=s=>{const out=[];let d=0,cur="",q=null;
    for(const c of s){if(q){cur+=c;if(c===q)q=null;continue;}
      if(c==='"'||c==="'"){q=c;cur+=c;continue;}
      if(c==="(")d++;if(c===")")d--;
      if(c===","&&d===0){out.push(cur.trim());cur="";continue;}cur+=c;}
    out.push(cur.trim());return out;};
  // Names defined anywhere by the user: a builtin call is only
  // arity-checked statically when the name is not shadowed.
  const userNames=new Set();
  for(const l of L){
    let m;
    if(l.head==="FN")l.frame.trim().split(/\s+/).forEach(n=>userNames.add(n));
    if(["SET","LIST","RECORD"].includes(l.head)&&(m=l.frame.match(/^([a-z][a-z0-9_]*)/)))userNames.add(m[1]);
    if(l.head==="MODULE")userNames.add(l.frame.trim());
    if(l.head==="IMPORT")userNames.add(l.frame.trim());
    if(l.head==="LOOP"&&(m=l.frame.match(/^([a-z][a-z0-9_]*)\s+from\s+/)))userNames.add(m[1]);
  }
  const checkExpr=(src,what)=>{
    let ast;try{ast=parseExpr(src);}catch(e){return `${what}: ${e.message}`;}
    const walk=n=>{
      if(!n||typeof n!=="object")return null;
      if(n.call){
        if(n.call.var&&Object.hasOwn(BUILTIN_ARITY,n.call.var)&&
           !userNames.has(n.call.var)&&n.args.length!==BUILTIN_ARITY[n.call.var])
          return `${n.call.var} expects ${BUILTIN_ARITY[n.call.var]} args, got ${n.args.length}`;
        return walk(n.call)||n.args.map(walk).find(Boolean)||null;
      }
      return walk(n.l)||walk(n.r)||walk(n.field)||null;
    };
    const bad=walk(ast);return bad?`${what}: ${bad}`:null;
  };
  const stack=[];
  const inModuleBody=()=>{
    for(let i=stack.length-1;i>=0;i--){
      if(stack[i].head==="FN")return false;
      if(stack[i].head==="MODULE")return true;
    }
    return false;
  };
  for(const l of L){
    if(inModuleBody()&&!["FN","WHEN","ELSE","LOOP","END"].includes(l.head))
      return fail(`MODULE body may only define FN, got ${l.head}`);
    let bad=null;
    if(l.head==="WHEN"){
      bad=checkExpr(l.frame,"WHEN");if(bad)return fail(bad);
      stack.push({head:"WHEN",elseSeen:false});
    }else if(l.head==="LOOP"){
      const wh=l.frame.match(/^while\s+(.+)$/s);
      const counted=l.frame.match(/^(\S+)\s+from\s+(.+)\s+to\s+(.+)$/s);
      if(wh){bad=checkExpr(wh[1],"LOOP while");if(bad)return fail(bad);}
      else if(counted){
        if(!isValidName(counted[1]))return fail(`LOOP variable name invalid: ${counted[1]}`);
        bad=checkExpr(counted[2],"LOOP from")||checkExpr(counted[3],"LOOP to");
        if(bad)return fail(bad);
      }else return fail("LOOP needs [i from a to b] or [while expr]");
      stack.push({head:"LOOP"});
    }else if(l.head==="FN"){
      const parts=l.frame.trim().split(/\s+/);
      if(!isValidName(parts[0]))return fail(`FN name invalid: ${parts[0]}`);
      const seen=new Set();
      for(const param of parts.slice(1)){
        if(!isValidName(param))return fail(`FN parameter name invalid: ${param}`);
        if(seen.has(param))return fail(`duplicate FN parameter ${param}`);
        seen.add(param);
      }
      stack.push({head:"FN"});
    }else if(l.head==="MODULE"){
      if(stack.length)return fail("MODULE must be top-level (no nested MODULE, none inside FN/WHEN/LOOP)");
      if(!isValidName(l.frame.trim()))return fail("MODULE needs [name]");
      stack.push({head:"MODULE"});
    }else if(l.head==="ELSE"){
      const top=stack[stack.length-1];
      if(!top||top.head!=="WHEN")return fail("ELSE without WHEN");
      if(top.elseSeen)return fail("duplicate ELSE in WHEN block");
      top.elseSeen=true;
    }else if(l.head==="END"){
      if(!stack.length)return fail("END without block");stack.pop();
    }else if(l.head==="RETURN"){
      if(!stack.some(x=>x.head==="FN"))return fail("RETURN outside FN");
      bad=checkExpr(l.frame,"RETURN");if(bad)return fail(bad);
    }else if(l.head==="SET"){
      const m=l.frame.match(/^(\S+)\s*=\s*(.+)$/s);
      if(!m||!isValidName(m[1]))return fail("SET needs [name = expression]");
      bad=checkExpr(m[2],"SET");if(bad)return fail(bad);
    }else if(l.head==="PRINT"){
      bad=checkExpr(l.frame,"PRINT");if(bad)return fail(bad);
    }else if(l.head==="LIST"){
      const m=l.frame.match(/^(\S+)\s*=\s*(.*)$/s);
      if(!m||!isValidName(m[1]))return fail("LIST needs [name = values]");
      if(m[2].trim()){
        for(const item of splitTop(m[2])){
          if(!item)return fail("LIST has an empty item");
          bad=checkExpr(item,"LIST");if(bad)return fail(bad);
        }
      }
    }else if(l.head==="PUSH"){
      const parts=splitTop(l.frame);
      if(parts.length!==2||!isValidName(parts[0])||!parts[1])
        return fail("PUSH needs [name, value]");
      bad=checkExpr(parts[1],"PUSH");if(bad)return fail(bad);
    }else if(l.head==="SETAT"){
      const parts=splitTop(l.frame);
      if(parts.length!==3||!isValidName(parts[0])||!parts[1]||!parts[2])
        return fail("SETAT needs [name, index, value]");
      bad=checkExpr(parts[1],"SETAT index")||checkExpr(parts[2],"SETAT value");
      if(bad)return fail(bad);
    }else if(l.head==="INTERFACE"){
      if(!/^[A-Z][A-Za-z0-9_]*(\s+extends\s+[A-Z][A-Za-z0-9_]*)?\s*=\s*[A-Za-z_][A-Za-z0-9_]*\s*:\s*\w+(\s*,\s*[A-Za-z_][A-Za-z0-9_]*\s*:\s*\w+)*$/.test(l.frame))
        return fail("INTERFACE needs [Name = field: type, ...]");
    }else if(l.head==="RECORD"){
      const m=l.frame.match(/^(\S+?)(?:\s*:\s*[A-Z][A-Za-z0-9_]*)?\s*=\s*(.*)$/s);
      if(!m||!isValidName(m[1]))return fail("RECORD needs [name = field: value, ...]");
      if(m[2].trim()){
        for(const part of splitTop(m[2])){
          const fm=part.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.+)$/s);
          if(!fm||!FIELD_RE.test(fm[1]))
            return fail(`RECORD field needs name: value, got ${part}`);
          bad=checkExpr(fm[2],"RECORD");if(bad)return fail(bad);
        }
      }
    }else if(l.head==="SETF"){
      const parts=splitTop(l.frame);
      if(parts.length!==3||!isValidName(parts[0])||!FIELD_RE.test(parts[1])||!parts[2])
        return fail("SETF needs [name, field, value]");
      bad=checkExpr(parts[2],"SETF");if(bad)return fail(bad);
    }else if(l.head==="IMPORT"){
      if(!/^[a-z][a-z0-9_-]*$/.test(l.frame.trim()))return fail("IMPORT needs [module-name]");
    }else if(l.head==="VERIFY"){
      // VERIFY ? [words] is the agent natural-language assertion form:
      // valid in a plan, but no executable backend may claim it passed
      // mechanically; each fails closed at that line. Mechanical forms
      // are VERIFY [expr], [last == x] and [contains: x] (no ?).
      if(l.operator==="?"){/* natural-language assertion */}
      else if(/^last\s*==\s*\S/.test(l.frame)||/^contains:\s*\S/.test(l.frame)){/* special forms */}
      else{bad=checkExpr(l.frame,"VERIFY");if(bad)return fail(bad);}
    }
  }
  if(stack.length)return fail(`unclosed block ${stack[stack.length-1].head}`);
  const report=L.find(l=>l.head==="REPORT");
  if(report&&!(words(report.frame).includes("proof")&&words(report.frame).includes("ledger")&&!words(report.frame).includes("no")))return fail("REPORT must carry [ledger, proof]");
  return {verdict:"PASS",reason:null,ast,source:src,held:[...held]};
}
export function gate(text){const v=validate(text);if(v.verdict!=="PASS")throw new Error("gate blocked: "+v.reason);return v.ast;}
