import fs from "node:fs";
import {createJepa,generatePrograms,toPairs} from "./src/jepa.mjs";
// Reproduce + baseline: trained ranking vs chance and vs untrained.
const held=generatePrograms(100,999);
function ranking(jepa){let ok=0,total=0;
  for(const lines of held){
    for(let i=2;i<lines.length;i++){const ctx=lines.slice(0,i);
      const cands=[lines[i],"STOP [halt now]","ASK [creator: unknown]","DELEGATE [other: task]","ACT [delete: files]"];
      const ranked=jepa.rankCandidates(ctx,cands);
      if(ranked[0].index===0)ok++; total++;}}
  return ok/total;}
const untrained=createJepa({dim:24,seed:42});
console.log("untrained ranking",ranking(untrained).toFixed(3),"chance 0.200");
const trained=createJepa({dim:24,seed:42});
trained.loadWeights(JSON.parse(fs.readFileSync("jepa-weights.json","utf8")));
console.log("trained ranking",ranking(trained).toFixed(3));
console.log("note: held-out synthetic templates; transfer/robustness unproven, Gate 3 road");
