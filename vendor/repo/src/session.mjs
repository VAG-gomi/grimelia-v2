import {createRuntime} from "./runtime.mjs";
import {compactTokenCount} from "./compact.mjs";
// Session header: ASL/GOAL/HOLD ceremony is paid ONCE per agent session,
// not once per task. Each task body is still fully validated and proofed:
// header + body + REPORT goes through the normal runtime gate every run.
export const DEFAULT_HEADER=`ASL [creator: code task]
GOAL [finish code work]
HOLD [delete, spend, send]`;
export function createSession({tools={},header=DEFAULT_HEADER}={}){
  const runtime=createRuntime({tools});
  let runs=0,bodyTokens=0;
  return {
    header,
    headerTokens:compactTokenCount(header),
    async run(body){
      if(typeof body!=="string")
        throw new TypeError("session body must be a string");
      // A REPORT head at the start of any line (including the first)
      // is the body's own REPORT; REPORT inside a frame/string is not.
      const text=/^[ \t]*REPORT\b/m.test(body)?`${header}\n${body}`
        :`${header}\n${body}\nREPORT [ledger, proof]`;
      // Token counting must not pre-empt the gate: an unparseable body
      // still goes to the runtime and comes back REPAIR, with a rough
      // whitespace token estimate for stats.
      let tokens;
      try{tokens=compactTokenCount(body);}
      catch{tokens=body.split(/\s+/).filter(Boolean).length;}
      // Count only runs that actually completed (DONE/FAIL/REPAIR
      // verdicts); a throw is not a run and must not move stats.
      const result=await runtime.run(text);
      runs++; bodyTokens+=tokens;
      return result;
    },
    tokenCost(){return compactTokenCount(header)+bodyTokens;},
    stats(){return {runs,headerTokens:compactTokenCount(header),
      bodyTokens,totalTokens:this.tokenCost()};}
  };
}
