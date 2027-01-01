import fs from "node:fs";import path from "node:path";
import {createJepa,generatePrograms,toPairs,parse} from "./src/index.mjs";
// Real traces: every example + stdlib program in the package.
const files=[];
for(const dir of ["examples","std"])
  for(const f of fs.readdirSync(dir))
    if(f.endsWith(".jerusalem")||f.endsWith(".agent"))
      files.push(path.join(dir,f));
const real=files.map(f=>{
  try{return parse(fs.readFileSync(f,"utf8")).lines.map(l=>
    `${l.head}${l.operator?" "+l.operator:""}${l.depth?" @"+l.depth:""}${l.frame?` [${l.frame}]`:""}`);}
  catch{return null;}
}).filter(Boolean);
console.log("real trace programs:",real.length,files.join(", "));
// repeat real traces so they matter beside synthetic body
const programs=[...generatePrograms(400,1),
  ...Array.from({length:30},()=>real).flat()];
const jepa=createJepa({dim:24,seed:42});
const r=jepa.train(toPairs(programs),{epochs:60,lr:0.05});
console.log("loss",r.firstLoss.toFixed(4),"->",r.finalLoss.toFixed(4),
  "meanStd",r.meanStd.toFixed(3));
// held-out synthetic ranking
const held=generatePrograms(100,999);let hit=0,total=0;
for(const lines of held)for(let i=2;i<lines.length;i++){
  const cands=[lines[i],"STOP [halt now]","ASK [creator: unknown]",
    "DELEGATE [other: task]","ACT [delete: files]"];
  const ranked=jepa.rankCandidates(lines.slice(0,i),cands);
  if(ranked[0].index===0)hit++;total++;
}
console.log(`held-out ranking ${hit}/${total} = ${(100*hit/total).toFixed(1)}% chance 20%`);
fs.writeFileSync("jepa-weights.json",JSON.stringify(jepa.weights()));
console.log("weights saved jepa-weights.json",
  fs.statSync("jepa-weights.json").size,"bytes");
