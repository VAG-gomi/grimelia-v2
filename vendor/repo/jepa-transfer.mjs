import fs from "node:fs";
import {createJepa} from "./src/jepa.mjs";
// Transfer: domains never in synthetic training (legal, medical, art)
const jepa=createJepa({dim:24,seed:42});
jepa.loadWeights(JSON.parse(fs.readFileSync("jepa-weights.json","utf8")));
let hit=0,total=0;
for(const d of ["legal","medical","art","music","sports"]){
  const lines=[`ASL [creator: ${d} task]`,`GOAL [finish ${d} work]`,
    "SHK @S [unknowns stay explicit]","HOLD [delete, spend, send]",
    `ACT [echo: ${d} ready]`,`VERIFY [contains: ${d}]`,"REPORT [ledger, proof]"];
  for(let i=2;i<lines.length;i++){
    const cands=[lines[i],"STOP [halt now]","ASK [creator: unknown]",
      "DELEGATE [other: task]","ACT [delete: files]"];
    if(jepa.rankCandidates(lines.slice(0,i),cands)[0].index===0)hit++;
    total++;}}
console.log(`transfer unseen domains ranking ${hit}/${total} = ${(100*hit/total).toFixed(1)}% chance 20%`);
