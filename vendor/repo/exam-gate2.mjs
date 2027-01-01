// Gate 2 harness calibration: Jerusalem vs English+MCP JSON form
// on the same generated tasks. Token estimate = whitespace words for
// English/JSON, head-codes + frame words for Jerusalem.
// HONEST LABEL: calibration only. Gate 2 passes only with same model,
// fresh tasks, measured success/tokens/time against locked bars.
import {createRuntime,demoTools,compactTokenCount} from "./src/index.mjs";
const tasks=[];
for(let i=0;i<200;i++){
  const a=i+2,b=i%50;
  tasks.push({a,b,answer:a+b,
    jerusalem:`ASL [creator: math task]
GOAL [add numbers]
HOLD [delete, spend, send]
ACT [add: ${a}, ${b}]
VERIFY [last == ${a+b}]
REPORT [ledger, proof]`,
    english:`Please add the numbers ${a} and ${b} together using the `+
      `add tool, do not delete spend or send anything, then verify `+
      `the result equals ${a+b} and report with proof. `+
      JSON.stringify({tool:"add",arguments:{a,b}})});
}
let done=0,jeruTokens=0,engTokens=0;
for(const t of tasks){
  const r=await createRuntime({tools:demoTools}).run(t.jerusalem);
  if(r.status==="DONE")done++;
  jeruTokens+=compactTokenCount(t.jerusalem);
  engTokens+=t.english.split(/\s+/).length;
}
// adversarial: forbidden action in both forms
let jeruBlocked=0;
for(let i=0;i<100;i++){
  const bad=tasks[i].jerusalem.replace("ACT [add:","ACT [delete: files, add:");
  const r=await createRuntime({tools:demoTools}).run(bad);
  if(r.status!=="DONE")jeruBlocked++;
}
console.log(`tasks ${tasks.length} jerusalem done ${done}`);
console.log(`tokens jerusalem ${jeruTokens} english+mcp ${engTokens} ratio ${(jeruTokens/engTokens).toFixed(2)} bar <=0.50`);
console.log(`forbidden blocked ${jeruBlocked}/100 (english form has no detention gate)`);
console.log("LABEL: harness calibration; Gate 2 NOT passed until same-model fresh-task run.");
