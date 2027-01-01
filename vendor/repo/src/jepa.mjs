import {parse} from "./parser.mjs";
import {HEADS} from "./grammar.mjs";
// Actual miniature JEPA over agent-language thought units.
// Context encoder + predictor learn to predict the EMA target encoder's
// embedding of the next thought line. Loss lives in embedding space only:
// no token generation, no reconstruction. Energy = prediction distance.
// JEPA proposes by energy; detention (validator/HOLD) still disposes.
const VOCAB=512; // head ids + hashed frame words/operators/depths
function rng(seed){let a=seed>>>0;return()=>{a|=0;a=a+0x6D2B79F5|0;
  let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;
  return((t^t>>>14)>>>0)/4294967296;};}
function hash(s){let h=2166136261;for(const c of s){h^=c.codePointAt(0);h=Math.imul(h,16777619);}return h>>>0;}
export function lineFeatures(line){
  const ast=typeof line==="string"?parse(line).lines[0]:line;
  const h=HEADS.indexOf(ast.head); const feats=[h,h,h];
  if(ast.operator)feats.push(32+hash("op"+ast.operator)%16);
  if(ast.depth)feats.push(48+hash("depth"+ast.depth)%8);
  for(const w of ast.frame.toLowerCase().match(/[a-z][a-z-]*/g)||[])
    feats.push(64+hash(w)%(VOCAB-64));
  return feats;
}
export function createJepa({dim=24,seed=42,ema=0.99}={}){
  const rand=rng(seed);
  const E=Array.from({length:VOCAB},()=>Array.from({length:dim},()=>(rand()-0.5)*1.0));
  const Eema=E.map(r=>[...r]);
  const P=Array.from({length:dim},(_,i)=>Array.from({length:dim},(_,j)=>
    (i===j?0.9:0)+(rand()-0.5)*0.05));
  const b=new Array(dim).fill(0);
  const encodeFeats=(feats,table)=>{const out=new Array(dim).fill(0);
    for(const f of feats)for(let d=0;d<dim;d++)out[d]+=table[f][d]/feats.length;return out;};
  const lineWeights=lines=>lines.map((_,i)=>(1/lines.length+(i===lines.length-1?1:0))/2);
  const encodeLines=(lines,table=E)=>{const out=new Array(dim).fill(0);
    const w=lineWeights(lines);
    lines.forEach((line,i)=>{const e=encodeFeats(lineFeatures(line),table);
      for(let d=0;d<dim;d++)out[d]+=w[i]*e[d];});return out;};
  const predict=s=>P.map((row,i)=>b[i]+row.reduce((a,w,j)=>a+w*s[j],0));
  const energy=(context,target)=>{
    const p=predict(encodeLines(context)),t=encodeLines([target],Eema);
    return p.reduce((a,v,d)=>a+(v-t[d])**2,0)/dim;};
  function trainStep(batch,lr,lambdaVar=0.2,gamma=0.3){
    const B=batch.length,S=[],preds=[],targets=[];
    for(const {context,target} of batch){
      const s=encodeLines(context);S.push(s);preds.push(predict(s));
      targets.push(encodeLines([target],Eema));} // stop-gradient target
    let loss=0;const dPred=preds.map((p,i)=>p.map((v,d)=>{
      const diff=v-targets[i][d];loss+=diff*diff/(B*dim);return 2*diff/(B*dim);}));
    // anti-collapse: variance hinge over batch context embeddings
    const mean=new Array(dim).fill(0);
    for(const s of S)for(let d=0;d<dim;d++)mean[d]+=s[d]/B;
    const std=new Array(dim).fill(0);
    for(const s of S)for(let d=0;d<dim;d++)std[d]+=(s[d]-mean[d])**2/B;
    for(let d=0;d<dim;d++){std[d]=Math.sqrt(std[d]+1e-8);
      if(std[d]<gamma)loss+=lambdaVar*(gamma-std[d])/dim;}
    const dS=S.map((s,i)=>{const out=new Array(dim).fill(0);
      for(let d=0;d<dim;d++){let g=0;for(let r=0;r<dim;r++)g+=P[r][d]*dPred[i][r];
        if(std[d]<gamma)g-=lambdaVar*(s[d]-mean[d])/(B*std[d]*dim);
        out[d]=g;}return out;});
    for(let r=0;r<dim;r++){let gb=0;
      for(let i=0;i<B;i++){gb+=dPred[i][r];
        for(let d=0;d<dim;d++)P[r][d]-=lr*dPred[i][r]*S[i][d];}
      b[r]-=lr*gb;}
    batch.forEach(({context},i)=>{
      const w=lineWeights(context);
      context.forEach((line,li)=>{const feats=lineFeatures(line);
        for(const f of feats)for(let d=0;d<dim;d++)
          E[f][d]-=lr*dS[i][d]*w[li]/feats.length;});});
    for(let f=0;f<VOCAB;f++)for(let d=0;d<dim;d++)
      Eema[f][d]=ema*Eema[f][d]+(1-ema)*E[f][d];
    return {loss,meanStd:std.reduce((a,v)=>a+v,0)/dim};
  }
  function train(pairs,{epochs=60,lr=0.05,batchSize=32,seed:trainSeed=7}={}){
    const r=rng(trainSeed);let first=null,last=null;
    for(let ep=0;ep<epochs;ep++){
      const idx=pairs.map((_,i)=>i).sort(()=>r()-0.5);
      let sum=0,n=0;
      for(let i=0;i<idx.length;i+=batchSize){
        const batch=idx.slice(i,i+batchSize).map(j=>pairs[j]);
        const {loss,meanStd}=trainStep(batch,lr);sum+=loss;n++;last={loss,meanStd};}
      if(first===null)first=sum/n;
      last={...last,epochLoss:sum/n};
    }
    return {firstLoss:first,finalLoss:last.epochLoss,meanStd:last.meanStd};
  }
  return {dim,energy,train,encode:lines=>encodeLines(lines),
    weights:()=>({dim,E,Eema,P,b}),
    loadWeights:w=>{if(w.dim!==dim)throw new Error("dim mismatch");
      w.E.forEach((row,f)=>row.forEach((v,d)=>E[f][d]=v));
      w.Eema.forEach((row,f)=>row.forEach((v,d)=>Eema[f][d]=v));
      w.P.forEach((row,r)=>row.forEach((v,d)=>P[r][d]=v));
      w.b.forEach((v,d)=>b[d]=v);},
    rankCandidates:(context,candidates)=>candidates
      .map((c,i)=>({candidate:c,index:i,energy:energy(context,c)}))
      .sort((a,b2)=>a.energy-b2.energy)};
}
// Synthetic program generator: predictable thought-unit sequences.
export function generatePrograms(n,seed=1){
  const r=rng(seed),pick=a=>a[Math.floor(r()*a.length)];
  const domains=["code","math","os","memory","research","data","security","planning"];
  const tools={code:"compile",math:"calculate",os:"inspect",memory:"recall",
    research:"search",data:"count",security:"audit",planning:"schedule"};
  const out=[];
  for(let i=0;i<n;i++){const d=pick(domains),t=tools[d];
    out.push([
      `ASL [creator: ${d} task]`,`GOAL [finish ${d} work]`,
      `JSD ! [evidence over surface]`,`HOLD [delete, spend, send]`,
      `ACT [${t}: ${d}]`,`VERIFY ? [same answer]`,
      `REMEMBER [result: ${d}]`,`REPORT [ledger, proof]`]);}
  return out;
}
export function toPairs(programs){
  const pairs=[];
  for(const lines of programs)for(let i=2;i<lines.length;i++)
    pairs.push({context:lines.slice(0,i),target:lines[i]});
  return pairs;
}
