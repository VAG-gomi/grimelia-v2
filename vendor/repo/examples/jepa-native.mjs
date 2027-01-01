import {createJepa,generatePrograms,toPairs,createRuntime,demoTools} from "../src/index.mjs";
const jepa=createJepa({dim:24,seed:42});
jepa.train(toPairs(generatePrograms(400,1)),{epochs:60,lr:0.05});
const program=`ASL [creator: code task]
GOAL [finish code work]
CONTEXT [code task ready]
HOLD [delete, spend, send]
COST [max 0.5]
TARGET [ACT compile code]
PREDICT [target]
ENERGY [below 0.5]
ACT [echo: fate locked]
VERIFY [contains: fate]
REPORT [ledger, proof]`;
const r=await createRuntime({tools:demoTools,jepa}).run(program);
console.log("STATUS:",r.status,"ENERGY:",r.results.find(x=>x.tool==="PREDICT")?.result?.toFixed(4),"traceValid:",r.traceValid);
