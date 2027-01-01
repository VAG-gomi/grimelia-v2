import {createTwoAgents,demoTools} from "../src/index.mjs";
const programB=`ASL [agent: helper task]
GOAL [add numbers]
HOLD [delete, spend, send]
ACT [add: 20, 22]
VERIFY [last == 42]
REPORT [ledger, proof]`;
const {a}=createTwoAgents({toolsB:demoTools,programB});
const programA=`ASL [creator: delegate adding]
GOAL [get sum from helper]
HOLD [delete, spend, send]
DELEGATE [helper: add]
VERIFY [last == 42]
REPORT [ledger, proof]`;
const r=await a.run(programA);
console.log("STATUS:",r.status,"RESULT:",r.results[0]?.result,"PROOF:",r.proof.slice(0,16)+"…","traceValid:",r.traceValid);
