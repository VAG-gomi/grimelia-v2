import {formatProgram,lintProgram,debugProgram,explainError} from "./tools.mjs";
import {diagnostics,completions} from "./lsp.mjs";
import {validate} from "./validator.mjs";
// EXAM-001 F-06: doctor reports invalid input, never throws on it.
//
// doctor is async because the debug check is real: debugProgram runs
// the program, and a program whose debug run FAILs (division by
// zero, failed VERIFY, ...) reports debug:false, distinguishable
// from a program that runs DONE. The previous sync version tested
// an unawaited Promise for non-undefined, which is true for every
// program — a vacuous check. Callers must await doctor(...).
export async function doctor(p){
  const explain=typeof explainError("ASL gate must be first")==="string";
  let v;
  try{v=validate(p);}catch(e){v={verdict:"REPAIR",reason:e.message};}
  if(!v||v.verdict!=="PASS")
    return {format:false,lint:false,debug:false,lsp:false,completions:false,
      explain,error:(v&&v.reason)||"invalid program"};
  const safe=(fn,fallback)=>{try{return fn();}catch{return fallback;}};
  // Completions takes a head prefix / cursor position, not a whole
  // program: completions(p) is [] for a complete program, and merely
  // being an array proved nothing. Probe real positions instead: a
  // partial head, and a fresh line after this program.
  const probe=safe(()=>completions("PRI"),null);
  const freshLine=safe(()=>completions(p+"\n"),null);
  let debug=false;
  try{debug=(await debugProgram(p)).status==="DONE";}catch{debug=false;}
  return {format:!!safe(()=>formatProgram(p),null),
    lint:Array.isArray(safe(()=>lintProgram(p),null)),
    debug,
    lsp:Array.isArray(safe(()=>diagnostics(p),null)),
    completions:Array.isArray(probe)&&probe.includes("PRINT")&&
      Array.isArray(freshLine)&&freshLine.includes("REPORT"),explain};
}
