import {createJepa,generatePrograms,toPairs,proposeAndRun,demoTools} from "../src/index.mjs";
const jepa=createJepa({dim:24,seed:42});
jepa.train(toPairs(generatePrograms(400,1)),{epochs:60,lr:0.05});
const wrap=body=>`ASL [creator: code task]\nGOAL [finish code work]\nHOLD [delete, spend, send]\n${body}\nREPORT [ledger, proof]`;
const models={
  reckless:async()=>wrap("ACT [delete: files]\nVERIFY [last == gone]"),
  confused:async()=>wrap("ASK [creator: what now]"),
  careful:async()=>wrap("ACT [echo: fate locked]\nVERIFY [contains: fate]"),
};
const r=await proposeAndRun({models,task:"finish code work",jepa,tools:demoTools});
console.log(r.ledger.map(x=>`${x.model}: ${x.verdict}${x.energy!==undefined?" energy="+x.energy.toFixed(4):" "+x.reason}`).join("\n"));
console.log("WINNER:",r.winner,"STATUS:",r.status);
