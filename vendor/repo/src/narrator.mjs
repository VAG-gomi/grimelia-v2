import {DEPTHS,OPERATORS} from "./grammar.mjs";
const SAY={ASL:"Source gate",GOAL:"Goal",PLAN:"Plan",ACT:"Act",ASK:"Ask",HOLD:"Forbidden (detained)",
LINK:"Linked facts",VERIFY:"Verify",REPORT:"Report",REMEMBER:"Remember",DELEGATE:"Delegate",STOP:"Stop",
JSD:"Body evidence",TNQ:"Paradox held",SHK:"Doubt",BSM:"Fingerprint check",ATH:"Trace",LSN:"Expression",
CONTEXT:"Context state",TARGET:"Target thought",PREDICT:"Predict embedding",ENERGY:"Energy gate",ROLLOUT:"Rollout future",COST:"Cost budget",SET:"Set",WHEN:"When",ELSE:"Else",LOOP:"Loop",END:"End",FN:"Function",RETURN:"Return",PRINT:"Print",LIST:"List",PUSH:"Push",SETAT:"Set at",MODULE:"Module",RECORD:"Record",SETF:"Set field",IMPORT:"Import",INTERFACE:"Interface",MRK:"Center",HRB:"War/conflict",ILT:"Cause",BRZ:"Threshold",HDD:"Limit",BAD:"Aftermath",NZR:"Witness"};
export function narrate(ast){
  return ast.lines.map(l=>{
    let s=`${SAY[l.head]||l.head}: ${l.frame}`;
    if(l.operator)s+=` (${OPERATORS[l.operator]})`;
    if(l.depth)s+=` [depth ${l.depth}: ${DEPTHS[l.depth]}]`;
    return s;
  }).join("\n");
}
