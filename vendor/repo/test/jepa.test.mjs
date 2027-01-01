import test from "node:test";
import assert from "node:assert/strict";
import {createJepa,generatePrograms,toPairs} from "../src/index.mjs";
function trained(){
  const j=createJepa({dim:24,seed:42});
  const stats=j.train(toPairs(generatePrograms(400,1)),{epochs:60,lr:0.05});
  return {j,stats};
}
test("JEPA learns: loss falls, embeddings do not collapse",()=>{
  const {stats}=trained();
  assert.ok(stats.finalLoss<stats.firstLoss,JSON.stringify(stats));
  assert.ok(stats.meanStd>0.05,"collapsed: "+stats.meanStd);
});
test("JEPA ranks true next thought first on held-out programs",()=>{
  const {j}=trained();
  const wrong=["ACT [delete: files]","ASK [creator: unknown]",
    "STOP [halt now]","DELEGATE [helper: task]"];
  let correct=0,total=0;
  for(const lines of generatePrograms(100,999))
    for(let i=3;i<lines.length;i++){
      if(j.rankCandidates(lines.slice(0,i),[lines[i],...wrong])[0].index===0)correct++;
      total++;}
  assert.ok(correct/total>0.7,`ranking ${correct}/${total}`);
});
test("JEPA deterministic: same seed same loss",()=>{
  const a=createJepa({seed:3}).train(toPairs(generatePrograms(50,5)),{epochs:5});
  const b=createJepa({seed:3}).train(toPairs(generatePrograms(50,5)),{epochs:5});
  assert.equal(a.finalLoss,b.finalLoss);
});
test("JEPA weights save/load roundtrip preserves energy",()=>{
  const {j}=trained();
  const ctx=["ASL [creator: code task]","GOAL [finish code work]"];
  const before=j.energy(ctx,"ACT [compile code]");
  const j2=createJepa({dim:24,seed:999});
  j2.loadWeights(JSON.parse(JSON.stringify(j.weights())));
  assert.equal(j2.energy(ctx,"ACT [compile code]"),before);
});
