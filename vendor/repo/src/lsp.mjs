import {validate} from "./validator.mjs";
import {parse} from "./parser.mjs";
import {HEADS} from "./grammar.mjs";
import {lintProgram,explainError} from "./tools.mjs";
// Language server core: diagnostics an editor can show live.
// Transport-agnostic; editor wraps it in LSP JSON-RPC.
//
// Every diagnostic carries a structured 1-based `line` (the same
// numbering lint warnings and parse errors use) and a `range`
// {startLine,startColumn,endLine,endColumn}, 1-based, end column
// exclusive, spanning the trimmed source line — an editor never has
// to parse the line number back out of the message string. A
// problem with no single source line (a missing GOAL, say) reports
// the line where it is detected; only a validator reason that names
// no locatable line at all reports line:null/range:null.
function rangeFor(text,line){
  if(!line||typeof text!=="string")return null;
  const raw=text.split(/\r?\n/)[line-1];
  if(raw===undefined)return null;
  const startColumn=raw.length-raw.trimStart().length+1;
  return {startLine:line,startColumn,endLine:line,
    endColumn:Math.max(startColumn,raw.trimEnd().length+1)};
}
// Locate a validator failure on a source line where that is
// deterministic: an explicit "line N:" prefix, or a structural rule
// whose offending line the AST identifies. Anything else stays null
// rather than guessing a wrong line.
function errorLine(text,reason){
  const explicit=/^line (\d+):/.exec(reason||"");
  if(explicit)return Number(explicit[1]);
  let lines;
  try{lines=parse(text).lines;}catch{return null;}
  const first=head=>lines.find(l=>l.head===head)?.line??null;
  const last=head=>[...lines].reverse().find(l=>l.head===head)?.line??null;
  const nth=(head,n)=>lines.filter(l=>l.head===head)[n]?.line??null;
  if(/ASL gate must be first|ASL source/.test(reason))return lines[0]?.line??null;
  const dup=/^duplicate (\w+)$/.exec(reason);
  if(dup)return nth(dup[1],1);
  if(/GOAL required|REPORT required/.test(reason))
    return lines.at(-1)?.line??null;
  if(/REPORT or STOP must be last|REPORT must carry/.test(reason))
    return last("REPORT")??lines.at(-1)?.line??null;
  if(/nothing may follow STOP/.test(reason)){
    const stop=lines.findIndex(l=>l.head==="STOP");
    return lines[stop+1]?.line??null;
  }
  if(/requires depth/.test(reason))
    return lines.find(l=>(l.head==="SHK"||l.head==="TNQ")&&!l.depth)?.line??null;
  if(/HOLD detention must come before|external source cannot command|detention violation/.test(reason))
    return lines.find(l=>["ACT","DELEGATE","PREDICT","ROLLOUT"].includes(l.head))?.line??null;
  if(/requires CONTEXT first/.test(reason))
    return lines.find(l=>["TARGET","PREDICT","ROLLOUT"].includes(l.head))?.line??null;
  if(/ENERGY needs/.test(reason))return first("ENERGY");
  if(/COST needs/.test(reason))return first("COST");
  if(/VERIFY must follow/.test(reason))
    return last("ACT")??last("DELEGATE");
  if(/unclosed block/.test(reason)){
    const stack=[];
    for(const l of lines){
      if(["WHEN","LOOP","FN","MODULE"].includes(l.head))stack.push(l);
      else if(l.head==="END")stack.pop();
    }
    return stack.at(-1)?.line??null;
  }
  return null;
}
export function diagnostics(text){
  const v=validate(text);
  if(v.verdict!=="PASS"){
    const line=errorLine(text,v.reason);
    return [{severity:"error",line,range:rangeFor(text,line),
      message:v.reason,hint:explainError(v.reason)}];
  }
  return lintProgram(text).map(w=>({severity:w.level==="error"?"error":"warning",
    line:w.line||null,range:rangeFor(text,w.line||null),message:w.message}));
}
// Completions for a head being typed: `prefix` is either the partial
// head itself ("VE") or document text up to the cursor, in which case
// the partial head is whatever starts the last line. A last line that
// already carries a frame ("REPORT [ledger, proof]") is not a head
// position, so it completes to [] — callers must not read that (or any
// array result) as proof completions work; doctor probes a real prefix.
// The head list is derived from grammar HEADS, never hardcoded, so
// roots and INTERFACE cannot drift out of completions again.
export function completions(prefix=""){
  if(typeof prefix!=="string")
    throw new TypeError("completions prefix must be a string");
  const lastLine=prefix.split(/\r?\n/).at(-1).trimStart();
  if(!/^[A-Za-z]*$/.test(lastLine))return [];
  return HEADS.filter(h=>h.startsWith(lastLine.toUpperCase()));
}
