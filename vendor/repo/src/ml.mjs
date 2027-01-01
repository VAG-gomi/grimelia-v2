// Deeper ML (Node host layer): CART decision tree, seeded random forest,
// MLP (tanh hidden, softmax output, standardised features), metrics,
// split and cross-validation. Deterministic for a given seed.
// Bounds: numeric finite features only, in-memory small/medium data,
// no GPU/distributed training, no categorical encoding, no model
// persistence format. Invalid data fails closed by throwing.
const rng=seed=>{let s=(seed>>>0)||1;
  return()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};};

function validateData(X,y,name){
  if(!Array.isArray(X)||X.length<2||!Array.isArray(y)||X.length!==y.length)
    throw new Error(`${name} needs paired X/y, n>=2`);
  const d=Array.isArray(X[0])?X[0].length:0;
  if(!d||X.some(r=>!Array.isArray(r)||r.length!==d||
      r.some(v=>typeof v!=="number"||!Number.isFinite(v))))
    throw new Error(`${name}: finite numeric feature rows of equal length`);
  if(y.some(v=>!(typeof v==="string"&&v.length>0)&&
      !(typeof v==="number"&&Number.isFinite(v))))
    throw new Error(`${name}: labels must be non-empty strings or finite numbers`);
  return d;
}
function validateRow(x,d,name){
  const row=Array.isArray(x)?x:[x];
  if(row.length!==d||row.some(v=>typeof v!=="number"||!Number.isFinite(v)))
    throw new Error(`${name}: predict needs ${d} finite numeric features`);
  return row;
}
const classesOf=y=>[...new Set(y)];
const countsOf=(y,classes)=>classes.map(c=>y.filter(v=>v===c).length);
const majority=(y,classes)=>{
  const counts=countsOf(y,classes);let best=0;
  for(let i=1;i<classes.length;i++)if(counts[i]>counts[best])best=i;
  return classes[best];};
// Probability/per-class objects are keyed by label, but distinct labels
// can stringify alike (1 vs "1"): plain String(c) keys would collide and
// silently overwrite each other. Colliding labels get typed keys
// ("number:1" / "string:1"); non-colliding labels keep plain keys, so
// predictProba(...).high and friends are unchanged.
const labelKeys=classes=>{
  // Round-2 scheme first (plain, typed on String collision), then
  // escalate any still-colliding keys: a literal "number:1" label
  // must not overwrite numeric 1's typed key. Escalation prefixes
  // the type and JSON-quotes the old key, so distinct labels in a
  // collision group always separate and keys only grow until they
  // cannot equal any remaining plain label. Ordinary and round-2
  // keys (high, number:1/string:1) are unchanged.
  const keys=classes.map((c,i)=>classes.some((d,j)=>j!==i&&
    String(d)===String(c))?`${typeof c}:${String(c)}`:String(c));
  for(;;){
    const seen=new Map(),dup=new Set();
    keys.forEach((k,i)=>{if(seen.has(k)){dup.add(seen.get(k));dup.add(i);}
      else seen.set(k,i);});
    if(!dup.size)return keys;
    for(const i of dup)
      keys[i]=`${typeof classes[i]}:${JSON.stringify(keys[i])}`;
  }
};
const probaObj=(classes,counts)=>{
  const total=counts.reduce((a,b)=>a+b,0)||1,keys=labelKeys(classes);
  return Object.fromEntries(classes.map((c,i)=>[keys[i],
    counts[i]/total]));};
// Unknown options fail closed: a typo'd option (learninRate, tree) must
// not be silently ignored while the caller believes it took effect.
function checkOpts(name,opts,allowed){
  if(opts===null||typeof opts!=="object"||Array.isArray(opts))
    throw new Error(`${name}: options must be an object`);
  for(const k of Object.keys(opts))
    if(!allowed.includes(k))throw new Error(`${name}: unknown option ${k}`);
  return opts;
}
function checkSeed(name,seed){
  if(!Number.isInteger(seed))
    throw new Error(`${name}: seed must be an integer`);
}
const gini=(y,classes)=>{
  if(!y.length)return 0;
  return 1-countsOf(y,classes).reduce((a,n)=>a+(n/y.length)**2,0);};

// --- CART decision tree (Gini splits) ---
function buildTree(X,y,classes,{maxDepth,minSamplesLeaf,minSamplesSplit,
    maxFeatures,rand,importance,depth=0}){
  const counts=countsOf(y,classes);
  const node={label:majority(y,classes),counts:[...counts],n:y.length,depth};
  if(depth>=maxDepth||y.length<minSamplesSplit||
     counts.filter(n=>n>0).length===1)return node;
  const d=X[0].length;
  let features=Array.from({length:d},(_,j)=>j);
  if(maxFeatures&&maxFeatures<d){
    for(let i=features.length-1;i>0;i--){
      const j=Math.floor(rand()*(i+1));[features[i],features[j]]=[features[j],features[i]];}
    features=features.slice(0,maxFeatures).sort((a,b)=>a-b);
  }
  const base=gini(y,classes);let best=null;
  for(const j of features){
    const values=[...new Set(X.map(r=>r[j]))].sort((a,b)=>a-b);
    for(let k=0;k<values.length-1;k++){
      const threshold=(values[k]+values[k+1])/2;
      const leftIdx=[],rightIdx=[];
      X.forEach((r,i)=>(r[j]<=threshold?leftIdx:rightIdx).push(i));
      if(leftIdx.length<minSamplesLeaf||rightIdx.length<minSamplesLeaf)continue;
      const yl=leftIdx.map(i=>y[i]),yr=rightIdx.map(i=>y[i]);
      const gain=base-(leftIdx.length/y.length)*gini(yl,classes)
                     -(rightIdx.length/y.length)*gini(yr,classes);
      if(!best||gain>best.gain+1e-12)
        best={gain,feature:j,threshold,leftIdx,rightIdx};
    }
  }
  if(!best||best.gain<=1e-12)return node;
  importance[best.feature]+=best.gain*y.length;
  const sub=idx=>buildTree(idx.map(i=>X[i]),idx.map(i=>y[i]),classes,
    {maxDepth,minSamplesLeaf,minSamplesSplit,maxFeatures,rand,importance,depth:depth+1});
  return {...node,feature:best.feature,threshold:best.threshold,gain:best.gain,
    left:sub(best.leftIdx),right:sub(best.rightIdx)};
}
const treeLeaf=(node,row)=>node.feature===undefined?node:
  treeLeaf(row[node.feature]<=node.threshold?node.left:node.right,row);
const treeDepth=node=>node.feature===undefined?node.depth:
  Math.max(treeDepth(node.left),treeDepth(node.right));
function checkTreeOpts(name,{maxDepth,minSamplesLeaf,minSamplesSplit}){
  if(!Number.isInteger(maxDepth)||maxDepth<0||maxDepth>64)
    throw new Error(`${name}: maxDepth must be an integer 0..64`);
  if(!Number.isInteger(minSamplesLeaf)||minSamplesLeaf<1)
    throw new Error(`${name}: minSamplesLeaf must be a positive integer`);
  if(!Number.isInteger(minSamplesSplit)||minSamplesSplit<2)
    throw new Error(`${name}: minSamplesSplit must be an integer >= 2`);
}
export function trainDecisionTree(X,y,opts={}){
  checkOpts("trainDecisionTree",opts,
    ["maxDepth","minSamplesLeaf","minSamplesSplit"]);
  const {maxDepth=8,minSamplesLeaf=1,minSamplesSplit=2}=opts;
  const d=validateData(X,y,"trainDecisionTree");
  checkTreeOpts("trainDecisionTree",{maxDepth,minSamplesLeaf,minSamplesSplit});
  const classes=classesOf(y),importance=Array(d).fill(0);
  const tree=buildTree(X,y,classes,{maxDepth,minSamplesLeaf,minSamplesSplit,
    maxFeatures:null,rand:rng(1),importance});
  const total=importance.reduce((a,b)=>a+b,0);
  const predict=x=>treeLeaf(tree,validateRow(x,d,"trainDecisionTree")).label;
  const predictProba=x=>probaObj(classes,
    treeLeaf(tree,validateRow(x,d,"trainDecisionTree")).counts);
  return {tree,classes,predict,predictProba,depth:treeDepth(tree),n:X.length,
    featureImportance:importance.map(v=>total?v/total:0),
    accuracy:X.reduce((a,r,i)=>a+(predict(r)===y[i]?1:0),0)/X.length};
}

// --- Random forest: bootstrap rows + per-split feature subsampling ---
export function trainRandomForest(X,y,opts={}){
  checkOpts("trainRandomForest",opts,["trees","maxDepth","minSamplesLeaf",
    "minSamplesSplit","seed","maxFeatures"]);
  const {trees=25,maxDepth=8,minSamplesLeaf=1,minSamplesSplit=2,seed=1,
    maxFeatures=null}=opts;
  const d=validateData(X,y,"trainRandomForest");
  checkTreeOpts("trainRandomForest",{maxDepth,minSamplesLeaf,minSamplesSplit});
  checkSeed("trainRandomForest",seed);
  if(!Number.isInteger(trees)||trees<1||trees>1000)
    throw new Error("trainRandomForest: trees must be an integer 1..1000");
  const mf=maxFeatures??Math.max(1,Math.round(Math.sqrt(d)));
  if(!Number.isInteger(mf)||mf<1||mf>d)
    throw new Error("trainRandomForest: maxFeatures must be an integer 1..features");
  const classes=classesOf(y),rand=rng(seed),importance=Array(d).fill(0);
  const forest=[],oobVotes=X.map(()=>Array(classes.length).fill(0));
  for(let t=0;t<trees;t++){
    const idx=Array.from({length:X.length},()=>Math.floor(rand()*X.length));
    const inBag=new Set(idx);
    const tree=buildTree(idx.map(i=>X[i]),idx.map(i=>y[i]),classes,
      {maxDepth,minSamplesLeaf,minSamplesSplit,maxFeatures:mf,rand,importance});
    forest.push(tree);
    X.forEach((row,i)=>{if(!inBag.has(i))
      oobVotes[i][classes.indexOf(treeLeaf(tree,row).label)]++;});
  }
  const total=importance.reduce((a,b)=>a+b,0);
  const votesFor=x=>{
    const row=validateRow(x,d,"trainRandomForest");
    const votes=Array(classes.length).fill(0);
    for(const tree of forest){
      const leaf=treeLeaf(tree,row),sum=leaf.counts.reduce((a,b)=>a+b,0)||1;
      leaf.counts.forEach((n,i)=>votes[i]+=n/sum);
    }
    return votes;};
  const predictProba=x=>probaObj(classes,votesFor(x));
  // Argmax by class index, never by stringified proba key (1 vs "1").
  const predict=x=>{
    const votes=votesFor(x);let best=0;
    for(let i=1;i<votes.length;i++)if(votes[i]>votes[best])best=i;
    return classes[best];};
  let oobCorrect=0,oobTotal=0;
  oobVotes.forEach((votes,i)=>{
    if(!votes.some(v=>v>0))return;oobTotal++;
    let best=0;for(let k=1;k<votes.length;k++)if(votes[k]>votes[best])best=k;
    if(classes[best]===y[i])oobCorrect++;});
  return {trees:forest,classes,predict,predictProba,n:X.length,seed,
    featureImportance:importance.map(v=>total?v/total:0),
    oobAccuracy:oobTotal?oobCorrect/oobTotal:null,
    accuracy:X.reduce((a,r,i)=>a+(predict(r)===y[i]?1:0),0)/X.length};
}

// --- MLP: tanh hidden layers, softmax output, full-batch gradient descent ---
export function trainMlp(X,y,opts={}){
  checkOpts("trainMlp",opts,["hidden","epochs","lr","learningRate","seed"]);
  const {hidden=[8],epochs=1000,seed=1}=opts;
  // learningRate is an alias for lr; supplying both with different
  // values is ambiguous, and either spelling is validated the same.
  if(opts.lr!==undefined&&opts.learningRate!==undefined&&
     opts.lr!==opts.learningRate)
    throw new Error("trainMlp: lr and learningRate disagree; pass one");
  const lr=opts.learningRate??opts.lr??0.2;
  const d=validateData(X,y,"trainMlp");
  if(!Array.isArray(hidden)||!hidden.length||hidden.length>4||
     hidden.some(h=>!Number.isInteger(h)||h<1||h>256))
    throw new Error("trainMlp: hidden must be 1..4 layers of 1..256 units");
  if(!Number.isInteger(epochs)||epochs<1||epochs>100000)
    throw new Error("trainMlp: epochs must be an integer 1..100000");
  if(typeof lr!=="number"||!Number.isFinite(lr)||lr<=0||lr>5)
    throw new Error("trainMlp: lr (learningRate) must be finite, 0<lr<=5");
  checkSeed("trainMlp",seed);
  const classes=classesOf(y);
  if(classes.length<2)throw new Error("trainMlp: needs at least 2 classes");
  const mean=Array.from({length:d},(_,j)=>X.reduce((a,r)=>a+r[j],0)/X.length);
  const std=Array.from({length:d},(_,j)=>{
    const s=Math.sqrt(X.reduce((a,r)=>a+(r[j]-mean[j])**2,0)/X.length);
    return s>0?s:1;});
  const Z=X.map(r=>r.map((v,j)=>(v-mean[j])/std[j]));
  const rand=rng(seed),sizes=[d,...hidden,classes.length];
  const W=[],B=[];
  for(let l=0;l<sizes.length-1;l++){
    const scale=Math.sqrt(2/(sizes[l]+sizes[l+1]));
    W.push(Array.from({length:sizes[l+1]},()=>
      Array.from({length:sizes[l]},()=>(rand()*2-1)*scale)));
    B.push(Array(sizes[l+1]).fill(0));
  }
  const forward=row=>{
    const acts=[row];let a=row;
    for(let l=0;l<W.length;l++){
      const z=W[l].map((w,i)=>w.reduce((s,wj,j)=>s+wj*a[j],B[l][i]));
      if(l===W.length-1){
        const m=Math.max(...z),e=z.map(v=>Math.exp(v-m)),sum=e.reduce((s,v)=>s+v,0);
        a=e.map(v=>v/sum);
      }else a=z.map(Math.tanh);
      acts.push(a);
    }
    return acts;};
  let loss=Infinity;
  for(let epoch=0;epoch<epochs;epoch++){
    const gW=W.map(w=>w.map(r=>r.map(()=>0))),gB=B.map(b=>b.map(()=>0));
    loss=0;
    for(let i=0;i<Z.length;i++){
      const acts=forward(Z[i]),out=acts[acts.length-1];
      const target=classes.indexOf(y[i]);
      loss-=Math.log(Math.max(out[target],1e-12));
      let delta=out.map((p,k)=>p-(k===target?1:0));
      for(let l=W.length-1;l>=0;l--){
        for(let a2=0;a2<W[l].length;a2++){
          gB[l][a2]+=delta[a2];
          for(let j=0;j<W[l][a2].length;j++)gW[l][a2][j]+=delta[a2]*acts[l][j];
        }
        if(l>0){
          const prev=Array(sizes[l]).fill(0);
          for(let j=0;j<sizes[l];j++){
            let s=0;for(let a2=0;a2<W[l].length;a2++)s+=W[l][a2][j]*delta[a2];
            prev[j]=s*(1-acts[l][j]**2);
          }
          delta=prev;
        }
      }
    }
    loss/=Z.length;
    for(let l=0;l<W.length;l++)
      for(let a2=0;a2<W[l].length;a2++){
        B[l][a2]-=lr*gB[l][a2]/Z.length;
        for(let j=0;j<W[l][a2].length;j++)W[l][a2][j]-=lr*gW[l][a2][j]/Z.length;
      }
  }
  const outFor=x=>{
    const row=validateRow(x,d,"trainMlp").map((v,j)=>(v-mean[j])/std[j]);
    return forward(row).at(-1);};
  const predictProba=x=>probaObj(classes,outFor(x));
  // Argmax by class index, never by stringified proba key (1 vs "1").
  const predict=x=>{
    const out=outFor(x);let best=0;
    for(let i=1;i<out.length;i++)if(out[i]>out[best])best=i;
    return classes[best];};
  return {classes,predict,predictProba,loss,hidden:[...hidden],seed,n:X.length,
    weights:W,biases:B,mean,std,
    accuracy:X.reduce((a,r,i)=>a+(predict(r)===y[i]?1:0),0)/X.length};
}

// --- Metrics / split / cross-validation ---
export function evaluateClassifier(yTrue,yPred){
  if(!Array.isArray(yTrue)||!yTrue.length||yTrue.length!==yPred?.length)
    throw new Error("evaluateClassifier needs paired non-empty yTrue/yPred");
  const labels=classesOf([...yTrue,...yPred]);
  const idx=new Map(labels.map((l,i)=>[l,i]));
  const matrix=labels.map(()=>labels.map(()=>0));
  yTrue.forEach((t,i)=>matrix[idx.get(t)][idx.get(yPred[i])]++);
  // Typed keys on stringify-collision (1 vs "1"); fromEntries so a
  // "__proto__" label is an own property, not a prototype mutation.
  const keys=labelKeys(labels);
  const perClassEntries=labels.map((label,i)=>{
    const tp=matrix[i][i];
    const fp=matrix.reduce((a,row)=>a+row[i],0)-tp;
    const fn=matrix[i].reduce((a,v)=>a+v,0)-tp;
    const precision=tp+fp?tp/(tp+fp):0,recall=tp+fn?tp/(tp+fn):0;
    return [keys[i],{precision,recall,
      f1:precision+recall?2*precision*recall/(precision+recall):0,
      support:matrix[i].reduce((a,v)=>a+v,0)}];});
  return {accuracy:yTrue.reduce((a,t,i)=>a+(t===yPred[i]?1:0),0)/yTrue.length,
    confusion:{labels,matrix},perClass:Object.fromEntries(perClassEntries),
    macroF1:perClassEntries.reduce((a,[,v])=>a+v.f1,0)/labels.length};
}
export function trainTestSplit(X,y,{testRatio=0.25,seed=1}={}){
  validateData(X,y,"trainTestSplit");
  if(typeof testRatio!=="number"||!(testRatio>0&&testRatio<1))
    throw new Error("trainTestSplit: testRatio must be between 0 and 1");
  const rand=rng(seed),order=X.map((_,i)=>i);
  for(let i=order.length-1;i>0;i--){
    const j=Math.floor(rand()*(i+1));[order[i],order[j]]=[order[j],order[i]];}
  const nTest=Math.min(X.length-1,Math.max(1,Math.round(X.length*testRatio)));
  const testIdx=order.slice(0,nTest),trainIdx=order.slice(nTest);
  return {XTrain:trainIdx.map(i=>X[i]),yTrain:trainIdx.map(i=>y[i]),
    XTest:testIdx.map(i=>X[i]),yTest:testIdx.map(i=>y[i])};
}
export function crossValidate(factory,X,y,{folds=5,seed=1}={}){
  validateData(X,y,"crossValidate");
  if(typeof factory!=="function")throw new Error("crossValidate needs a model factory");
  if(!Number.isInteger(folds)||folds<2||folds>X.length)
    throw new Error("crossValidate: folds must be an integer 2..n");
  const rand=rng(seed),order=X.map((_,i)=>i);
  for(let i=order.length-1;i>0;i--){
    const j=Math.floor(rand()*(i+1));[order[i],order[j]]=[order[j],order[i]];}
  const scores=[];
  for(let f=0;f<folds;f++){
    const testIdx=order.filter((_,i)=>i%folds===f);
    const trainIdx=order.filter((_,i)=>i%folds!==f);
    const model=factory(trainIdx.map(i=>X[i]),trainIdx.map(i=>y[i]));
    if(!model||typeof model.predict!=="function")
      throw new Error("crossValidate: factory must return a model with predict");
    scores.push(testIdx.reduce((a,i)=>a+(model.predict(X[i])===y[i]?1:0),0)/testIdx.length);
  }
  return {scores,folds,meanAccuracy:scores.reduce((a,b)=>a+b,0)/scores.length};
}
