import {createJepa,generatePrograms,toPairs} from "../src/index.mjs";
const jepa=createJepa({dim:24,seed:42});
const train=generatePrograms(400,1), held=generatePrograms(100,999);
console.log("train:",jepa.train(toPairs(train),{epochs:60,lr:0.05}));
let correct=0,total=0;
const wrongHeads=["ACT [delete: files]","ASK [creator: unknown]","STOP [halt now]","DELEGATE [helper: task]"];
for(const lines of held)for(let i=3;i<lines.length;i++){
  const ranked=jepa.rankCandidates(lines.slice(0,i),[lines[i],...wrongHeads]);
  if(ranked[0].index===0)correct++; total++;
}
console.log(`held-out next-thought ranking: ${correct}/${total} = ${(100*correct/total).toFixed(1)}% (chance 20%)`);
const ctx=held[0].slice(0,4);
console.log("energies:",jepa.rankCandidates(ctx,[held[0][4],...wrongHeads]).map(r=>`${r.candidate.split(" ")[0]}=${r.energy.toFixed(4)}`).join(" "));
