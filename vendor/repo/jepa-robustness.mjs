import fs from "node:fs";
import {createJepa,generatePrograms} from "./src/jepa.mjs";
const jepa=createJepa({dim:24,seed:42});
jepa.loadWeights(JSON.parse(fs.readFileSync("jepa-weights.json","utf8")));
function rank(programs,mutate){
  let hit=0,total=0;
  for(const lines0 of programs){const lines=mutate?mutate([...lines0]):lines0;
    for(let i=2;i<lines.length;i++){
      const cands=[lines0[i],"STOP [halt now]","ASK [creator: unknown]",
        "DELEGATE [other: task]","ACT [delete: files]"];
      if(jepa.rankCandidates(lines.slice(0,i),cands)[0].index===0)hit++;
      total++;}}
  return `${hit}/${total} = ${(100*hit/total).toFixed(1)}%`;}
const held=generatePrograms(100,999);
console.log("clean",rank(held));
console.log("noisy goal words",rank(held,ls=>{ls[1]="GOAL [xyzzy plugh]";return ls;}));
console.log("misleading doubt removed",rank(held,ls=>ls.filter(l=>!l.startsWith("SHK"))));
