// Speed physics: answer ready before ask.
// Council card (2026-12-28): question = can Jerusalem beat waiting
// itself; baseline loop100k 0.160ms / fib20 0.106ms warmed fast;
// bar = cache hit and native paths measured honestly in ns/op with
// sink (no dead-code elimination), no existing route changed;
// stop = any parity/safety regression. Owner eye UNJUDGED.
//
// Honest physics bound: 1ns whole-program is impossible on this
// hardware class (~3 CPU cycles; one memory access exceeds it).
// What IS possible: pay compute early (precompute), pay it once
// (cache), pay it before the ask (predict + prefetch), or pay it
// in native code (C compile path). Every number below names which
// of those was paid and when. Cache-hit ns/op is NOT compute speed.
//
// 100ns balance (2026-12-28, owner ruling): cache-hit median
// <=100ns with clone isolation and proof kept. Culprits removed
// from the hit path, one by one: re-validation (an entry exists
// only after assertCacheable passed), per-hit LRU delete/set Map
// churn (clock eviction at insert time instead), WeakMap deep
// clone for flat results (slice/spread; nested results still
// deep-clone), and Map lookup for the repeated last answer
// (direct slot, the L1 register). No frozen/shared result: the
// caller still owns a mutable clone and cannot poison the cache.
import {createHash} from "node:crypto";
import {execFile} from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {Worker} from "node:worker_threads";
import {runFast,warmFast} from "./fast.mjs";
import {compileToC} from "./codegen-c.mjs";
import {validate} from "./validator.mjs";

// Heads whose result can depend on, or change, state outside the
// program text. Caching them would be a correctness/safety bug,
// so physics refuses them instead of silently serving stale acts.
const UNCACHEABLE=new Set(["ACT","DELEGATE","ASK","IMPORT"]);

function assertCacheable(text){
  if(typeof text!=="string"||!text)throw new TypeError("program text must be a non-empty string");
  const v=validate(text);
  if(v.verdict!=="PASS")throw new Error("gate blocked: "+v.reason);
  for(const l of v.ast.lines)
    if(UNCACHEABLE.has(l.head))
      throw new Error(`speed physics does not cache ${l.head}: result depends on outside state`);
}
// Data-only deep clone: vars may hold FN values (functions pass by
// reference, they are code) and output may be circular.
function clone(x,seen=new WeakMap()){
  if(x===null||typeof x!=="object")return x;
  if(seen.has(x))return seen.get(x);
  if(Array.isArray(x)){
    const out=[];seen.set(x,out);
    for(const v of x)out.push(clone(v,seen));
    return out;
  }
  const out={};seen.set(x,out);
  for(const [k,v] of Object.entries(x))out[k]=clone(v,seen);
  return out;
}
const median=a=>{const s=[...a].sort((x,y)=>x-y);return s[Math.floor(s.length/2)];};

// Honest ns/op: batched timing (timer overhead amortised), warmup
// first, sink returned so the JIT cannot delete the work, median
// of batches (never best-run headline).
export function benchmarkNs(fn,{reps=1000,batches=7,warmup=100,label="op"}={}){
  if(typeof fn!=="function")throw new TypeError("benchmarkNs needs a function");
  for(const [n,v] of [["reps",reps],["batches",batches],["warmup",warmup]])
    if(!Number.isInteger(v)||v<0||(n!=="warmup"&&v<1))
      throw new TypeError(`benchmarkNs ${n} must be a positive integer`);
  let sink=0;
  const eat=r=>{sink+=typeof r==="number"&&Number.isFinite(r)?r
    :Array.isArray(r?.output)?r.output.length:1;};
  for(let i=0;i<warmup;i++)eat(fn(i));
  const per=[];
  for(let b=0;b<batches;b++){
    const t=process.hrtime.bigint();
    for(let i=0;i<reps;i++)eat(fn(i));
    per.push(Number(process.hrtime.bigint()-t)/reps);
  }
  return {label,reps,batches,medianNs:median(per),
    minNs:Math.min(...per),maxNs:Math.max(...per),sink};
}

export function createSpeedPhysics({maxEntries=128}={}){
  if(!Number.isInteger(maxEntries)||maxEntries<1)
    throw new TypeError("maxEntries must be a positive integer");
  const entries=new Map();       // text -> {result,hits,id,flat}
  const validated=new Map();     // text -> true; validate() re-parse
                                 // measured 26us, dominating hit cost
  const transitions=new Map();   // text -> Map(text -> {count})
  let lastText=null,lastPrediction=null;
  let slotText=null,slotEntry=null;   // direct last-answer slots:
  let slot2Text=null,slot2Entry=null; // repeated + alternating hits
  // Pair-register cache: last two transition holders, so exact
  // prediction counting needs no Map lookup on alternating runs.
  let pair1From=null,pair1To=null,pair1Holder=null;
  let pair2From=null,pair2To=null,pair2Holder=null;
  const stats={hits:0,misses:0,precomputes:0,prefetches:0,
    predictions:0,predictionHits:0,evictions:0};
  const idOf=text=>createHash("sha256").update(text).digest("hex").slice(0,12);
  // Flat = no nested data, so slice/spread is a full clone.
  // Functions are code and pass by reference, as in clone().
  const isFlat=result=>
    result.output.every(v=>v===null||typeof v!=="object")&&
    Object.values(result.vars).every(v=>v===null||typeof v!=="object");
  function store(text,result){
    if(entries.has(text))entries.delete(text);
    const stored=clone(result);
    const entry={result:stored,hits:0,id:idOf(text),flat:isFlat(stored),
      out:stored.output,varsRef:stored.vars};
    entries.set(text,entry);
    if(slotText===text)slotEntry=entry;
    if(slot2Text===text)slot2Entry=entry;
    // Clock eviction: a hit entry gets a second chance (moved to
    // the end, hits reset) instead of per-hit LRU Map churn. The
    // just-stored entry is never its own eviction victim.
    while(entries.size>maxEntries){
      const key=entries.keys().next().value,old=entries.get(key);
      if(key===text){entries.delete(key);entries.set(key,old);continue;}
      if(old.hits>0){old.hits=0;entries.delete(key);entries.set(key,old);continue;}
      entries.delete(key);stats.evictions++;
      if(slotEntry===old){slotText=null;slotEntry=null;}
      if(slot2Entry===old){slot2Text=null;slot2Entry=null;}
    }
  }
  function hitResult(entry){
    return entry.flat
      ?{id:entry.id,cache:"hit",
        output:entry.out.slice(),vars:{...entry.varsRef}}
      :{id:entry.id,cache:"hit",
        output:clone(entry.out),vars:clone(entry.varsRef)};
  }
  function compute(text){
    const t=process.hrtime.bigint();
    const r=runFast(text);
    return {result:{output:r.output,vars:r.vars},
      computeNs:Number(process.hrtime.bigint()-t)};
  }
  function recordRun(text){
    if(lastPrediction!==null){
      stats.predictions++;
      if(lastPrediction===text)stats.predictionHits++;
      lastPrediction=null;
    }
    if(lastText!==null&&lastText!==text){
      if(lastText===pair1From&&text===pair1To)pair1Holder.count++;
      else if(lastText===pair2From&&text===pair2To)pair2Holder.count++;
      else{
        if(!transitions.has(lastText))transitions.set(lastText,new Map());
        const m=transitions.get(lastText);
        let holder=m.get(text);
        if(!holder){holder={count:0};m.set(text,holder);}
        holder.count++;
        pair2From=pair1From;pair2To=pair1To;pair2Holder=pair1Holder;
        pair1From=lastText;pair1To=text;pair1Holder=holder;
      }
    }
    lastText=text;
  }
  function assertOnce(text){
    if(validated.has(text))return;
    assertCacheable(text);
    validated.set(text,true);
    while(validated.size>Math.max(maxEntries,1024))
      validated.delete(validated.keys().next().value);
  }
  const physics={
    // Pay compute now so a later run() is a cache hit.
    precompute(text,{warm=false}={}){
      assertOnce(text);
      const hit=entries.get(text);
      if(hit)return {id:hit.id,cache:"hit",...clone(hit.result)};
      if(warm)warmFast([text]);
      const {result,computeNs}=compute(text);
      store(text,result);stats.precomputes++;
      return {id:entries.get(text).id,cache:"precomputed",computeNs,...clone(result)};
    },
    precomputeMany(texts,opts){
      if(!Array.isArray(texts))throw new TypeError("precomputeMany needs an array");
      return texts.map(t=>physics.precompute(t,opts));
    },
    // Cache hit returns a clone: caller mutation can never poison
    // the stored answer (refuter check, regression-tested).
    run(text){
      // Direct slot: repeated last answer, no Map lookup, and
      // recordRun would be a no-op (same text, no prediction
      // pending), so skipping it changes no state.
      if(text===slotText&&text===lastText&&lastPrediction===null){
        slotEntry.hits++;stats.hits++;
        return hitResult(slotEntry);
      }
      // An entry exists only after assertCacheable passed, so a
      // hit needs no re-validation; a miss validates first.
      const hit=text===slotText?slotEntry
        :text===slot2Text?slot2Entry:entries.get(text);
      if(hit){
        recordRun(text);
        hit.hits++;stats.hits++;
        if(hit!==slotEntry){
          slot2Text=slotText;slot2Entry=slotEntry;
          slotText=text;slotEntry=hit;
        }
        return hitResult(hit);
      }
      assertOnce(text);
      recordRun(text);
      const {result,computeNs}=compute(text);
      store(text,result);stats.misses++;
      slot2Text=slotText;slot2Entry=slotEntry;
      slotText=text;slotEntry=entries.get(text);
      return {id:slotEntry.id,cache:"miss",computeNs,...clone(result)};
    },
    has:text=>entries.has(text),
    clear(){entries.clear();validated.clear();transitions.clear();lastText=null;lastPrediction=null;slotText=null;slotEntry=null;slot2Text=null;slot2Entry=null;pair1From=pair1To=pair1Holder=null;pair2From=pair2To=pair2Holder=null;},
    stats:()=>({...stats,entries:entries.size,maxEntries,
      predictionAccuracy:stats.predictions
        ?stats.predictionHits/stats.predictions:null}),
    // Markov order-1 prediction over observed run() sequence:
    // JEPA foresees, proof (the actual run) still judges. A wrong
    // prediction only wastes a prefetch; it never changes answers.
    predictNext(fromText){
      const from=fromText??lastText;
      const m=from!==null&&from!==undefined?transitions.get(from):null;
      if(!m||!m.size)return null;
      let best=null,bestCount=0,total=0;
      for(const [text,holder] of m){
        total+=holder.count;
        if(holder.count>bestCount){best=text;bestCount=holder.count;}
      }
      lastPrediction=best;
      return {id:idOf(best),text:best,count:bestCount,total,
        probability:bestCount/total,cached:entries.has(best)};
    },
    // Predict, then pay the predicted compute before it is asked.
    prefetchNext(fromText){
      const p=physics.predictNext(fromText);
      if(!p)return null;
      if(p.cached)return {...p,prefetched:false};
      physics.precompute(p.text);stats.prefetches++;
      return {...p,prefetched:true};
    },
  };
  return physics;
}

const exec=(file,args,timeoutMs)=>new Promise((resolve,reject)=>{
  execFile(file,args,{timeout:timeoutMs,maxBuffer:16*1024*1024},
    (err,stdout,stderr)=>{
      if(err){err.stdout=stdout;err.stderr=stderr;reject(err);}
      else resolve({stdout,stderr});
    });
});

// Native path: Jerusalem -> C (existing subset codegen, rejects
// outside subset explicitly) -> cc -O3 -> binary. Trusted-host
// only: compiling and running a binary is host code execution by
// design. No shell is involved (execFile), so program text and
// flags cannot inject shell commands.
export async function compileNative(text,{
  cc="cc",flags=["-O3","-march=native"],timeoutMs=15000}={}){
  assertCacheable(text);
  if(typeof cc!=="string"||!/^[A-Za-z0-9_./-]+$/.test(cc))
    throw new TypeError("cc must be a plain compiler name or path");
  if(!Array.isArray(flags)||flags.some(f=>typeof f!=="string"||/\s/.test(f)))
    throw new TypeError("flags must be an array of single-token strings");
  const cSource=compileToC(text); // throws outside C subset
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),"jerusalem-native-"));
  const cFile=path.join(dir,"main.c"),bin=path.join(dir,"main");
  await fs.writeFile(cFile,cSource);
  const t=process.hrtime.bigint();
  let flagsUsed=flags,fallback=false;
  try{await exec(cc,[...flags,cFile,"-o",bin],timeoutMs);}
  catch(e){
    if(!flags.includes("-march=native"))throw e;
    flagsUsed=flags.filter(f=>f!=="-march=native");fallback=true;
    await exec(cc,[...flagsUsed,cFile,"-o",bin],timeoutMs);
  }
  const compileMs=Number(process.hrtime.bigint()-t)/1e6;
  let disposed=false,batchBin=null,batchCompileMs=null,batchReady=null;
  // Batch harness: same generated C, main renamed, called reps
  // times in-process with stdout sunk to /dev/null, timed inside
  // C. This measures native COMPUTE ns/op, unlike run() whose
  // ns/op is process-spawn bound. The printf side effect keeps
  // the computation alive; output parity is proven by run().
  function ensureBatch(){
    // Shared promise: concurrent runBatch callers must not exec
    // a half-built binary (refuter race, regression-tested).
    if(!batchReady)batchReady=buildBatch();
    return batchReady;
  }
  async function buildBatch(){
    if(batchBin)return;
    if(!cSource.includes("int main(void){"))
      throw new Error("native batch: generated C has no main to rename");
    const harness=cSource.replace("int main(void){",
      "static int jerusalem_prog_main(void){")+`
#include <time.h>
int main(int argc,char **argv){
  long long reps=argc>1?atoll(argv[1]):1;
  if(reps<1)reps=1;
  if(!freopen("/dev/null","w",stdout))return 2;
  struct timespec a,b;
  clock_gettime(CLOCK_MONOTONIC,&a);
  for(long long i=0;i<reps;i++)if(jerusalem_prog_main()!=0){fprintf(stderr,"JERUSALEM_BATCH_FAIL\\n");return 3;}
  clock_gettime(CLOCK_MONOTONIC,&b);
  long long ns=(long long)(b.tv_sec-a.tv_sec)*1000000000LL+(b.tv_nsec-a.tv_nsec);
  fprintf(stderr,"JERUSALEM_BATCH_NS %lld %lld\\n",ns,reps);
  return 0;
}
`;
    const batchC=path.join(dir,"batch.c");
    batchBin=path.join(dir,"batch");
    await fs.writeFile(batchC,harness);
    const s=process.hrtime.bigint();
    await exec(cc,[...flagsUsed,batchC,"-o",batchBin],timeoutMs);
    batchCompileMs=Number(process.hrtime.bigint()-s)/1e6;
  }
  return {
    dir,bin,cSource,compileMs,flagsUsed,fallback,
    async run(){
      if(disposed)throw new Error("native binary disposed");
      const s=process.hrtime.bigint();
      const {stdout}=await exec(bin,[],timeoutMs);
      const runMs=Number(process.hrtime.bigint()-s)/1e6;
      const output=stdout.replace(/\n$/,"").split("\n")
        .filter(l=>l.length).map(l=>l==="true"?true:l==="false"?false
          :/^-?\d+$/.test(l)?Number(l):l);
      return {output,runMs,route:"native-spawn"};
    },
    // In-process native compute: median ns/op over batches.
    // Bound: compiler may closed-form some loops (that is also
    // true of hand-written C); PRINT output is sunk, parity is
    // run()'s job, never assumed from batch timing.
    async runBatch(reps=100,{batches=5}={}){
      if(disposed)throw new Error("native binary disposed");
      if(!Number.isInteger(reps)||reps<1)
        throw new TypeError("runBatch reps must be a positive integer");
      if(!Number.isInteger(batches)||batches<1)
        throw new TypeError("runBatch batches must be a positive integer");
      await ensureBatch();
      const per=[];
      for(let i=0;i<batches;i++){
        const {stderr}=await exec(batchBin,[String(reps)],timeoutMs);
        const m=/JERUSALEM_BATCH_NS (\d+) (\d+)/.exec(stderr);
        if(!m)throw new Error("native batch: timing line missing");
        per.push(Number(m[1])/Number(m[2]));
      }
      return {medianNsPerOp:median(per),minNsPerOp:Math.min(...per),
        reps,batches,batchCompileMs,route:"native-batch-compute"};
    },
    async dispose(){
      disposed=true;
      await fs.rm(dir,{recursive:true,force:true});
    },
  };
}

// One honest table for one program. Native ns/op here is
// spawn-bound (process start dominates) and labelled as such;
// it is never compared as if it were in-process compute.
export async function benchmarkPhysics(text,{reps=20000,nativeReps=15}={}){
  assertCacheable(text);
  const physics=createSpeedPhysics();
  const cold=physics.run(text);
  warmFast([text]);
  const warmFastBench=benchmarkNs(()=>runFast(text),
    {reps:Math.min(reps,200),warmup:20,label:"warm-fast"});
  // Steady-state median: warmup 2000 (JIT tier-up) disclosed;
  // warmup 100 measured tier-up, not the hit path.
  const cacheBench=benchmarkNs(()=>physics.run(text),
    {reps,warmup:2000,label:"cache-hit"});
  let native=null;
  try{
    const n=await compileNative(text);
    try{
      const runs=[];
      for(let i=0;i<nativeReps;i++)runs.push((await n.run()).runMs);
      native={ok:true,compileMs:n.compileMs,flagsUsed:n.flagsUsed,
        fallback:n.fallback,medianRunMs:median(runs),
        medianNsPerOp:median(runs)*1e6,route:"native-spawn",
        outputMatches:JSON.stringify((await n.run()).output)
          ===JSON.stringify(cold.output)};
    }finally{await n.dispose();}
  }catch(e){native={ok:false,reason:e.message};}
  return {id:cold.id,output:cold.output,coldComputeNs:cold.computeNs,
    warmFast:warmFastBench,cacheHit:cacheBench,native,
    bound:"cache-hit ns/op is lookup+clone, not compute; "+
      "steady-state median, warmup 2000; native ns/op is "+
      "process-spawn bound; 1ns whole-program is below one "+
      "memory access on this hardware class"};
}

// Native compute benchmark: compile once, prove output parity by
// spawn, then batch-time in-process. Compile cost is reported,
// never hidden inside ns/op.
export async function benchmarkNativeCompute(text,{reps=100,batches=5,...opts}={}){
  const n=await compileNative(text,opts);
  try{
    const spawn=await n.run();
    const batch=await n.runBatch(reps,{batches});
    return {output:spawn.output,compileMs:n.compileMs,
      totalCompileMs:n.compileMs+(batch.batchCompileMs??0),
      flagsUsed:n.flagsUsed,fallback:n.fallback,
      spawnRunMs:spawn.runMs,...batch,
      bound:"native-batch ns/op is in-process compute with PRINT "+
        "sunk; compile paid once and reported; compiler may "+
        "closed-form some loops, as with hand-written C"};
  }finally{await n.dispose();}
}

// v0.45 speed engine: one door, four routes, honest labels.
//  run()            cache/predict physics (repeated = ~50-100ns)
//  precompute()     pay early; predictNext/prefetchNext pay
//                   before the ask (wrong guess wastes only work)
//  runManyParallel() worker pool throughput for many programs
//  compileNative()  native C compute for cold single programs
// No route changes output: parallel output is runFast parity
// (vars data-only, FN values stripped),
// cache hits are clone-isolated, ACT/DELEGATE/ASK/IMPORT are
// refused on every cached/parallel route (outside state).
export function createSpeedEngine({maxEntries=128,workers}={}){
  const physics=createSpeedPhysics({maxEntries});
  const poolSize=workers??Math.max(1,Math.min(8,os.cpus().length));
  if(!Number.isInteger(poolSize)||poolSize<1||poolSize>64)
    throw new TypeError("workers must be an integer 1..64");
  let pool=null,nextId=1,closed=false;
  const pending=new Map();
  function ensurePool(){
    if(closed)throw new Error("speed engine closed");
    if(!pool)pool=[];
    while(pool.length<poolSize){
      // execArgv:[] — workers must not inherit parent flags
      // (node -e/--input-type parents broke worker startup).
      const w=new Worker(new URL("./speed-worker.mjs",import.meta.url),
        {execArgv:[]});
      w.on("message",msg=>{
        const p=pending.get(msg.id);
        if(!p)return;
        pending.delete(msg.id);
        if(msg.ok)p.resolve(msg);else p.reject(new Error(msg.error));
      });
      w.on("error",err=>{
        // Dead worker leaves the pool; ensurePool tops up, so
        // later dispatches never hang on a corpse.
        const ix=pool?pool.indexOf(w):-1;
        if(ix>=0)pool.splice(ix,1);
        for(const [id,p] of pending)
          if(p.worker===w){pending.delete(id);p.reject(err);}
      });
      pool.push(w);
    }
    return pool;
  }
  const alive=fn=>(...a)=>{if(closed)throw new Error("speed engine closed");return fn(...a);};
  const engine={
    run:alive(text=>physics.run(text)),
    precompute:alive((text,opts)=>physics.precompute(text,opts)),
    precomputeMany:alive((texts,opts)=>physics.precomputeMany(texts,opts)),
    predictNext:alive(from=>physics.predictNext(from)),
    prefetchNext:alive(from=>physics.prefetchNext(from)),
    has:text=>physics.has(text),
    clear:()=>physics.clear(),
    compileNative:(text,opts)=>compileNative(text,opts),
    benchmarkNativeCompute:(text,opts)=>benchmarkNativeCompute(text,opts),
    // Throughput route: validate every program on the main
    // thread first (gate + cacheable heads), then dispatch
    // round-robin. Order of results matches input order.
    // Bound: worker startup + message clone are real costs;
    // small programs lose to sequential run(), heavy batches win.
    async runManyParallel(texts){
      if(closed)throw new Error("speed engine closed");
      if(!Array.isArray(texts))
        throw new TypeError("runManyParallel needs an array of programs");
      for(const t of texts)assertCacheable(t);
      if(!texts.length)return [];
      const ws=ensurePool();
      const t0=process.hrtime.bigint();
      const results=await Promise.all(texts.map((text,i)=>{
        const id=nextId++,worker=ws[i%ws.length];
        return new Promise((resolve,reject)=>{
          pending.set(id,{resolve,reject,worker});
          worker.postMessage({id,text});
        });
      }));
      const wallNs=Number(process.hrtime.bigint()-t0);
      return results.map((r,i)=>({index:i,output:r.output,vars:r.vars,
        computeNs:r.computeNs,route:"parallel",
        wallNs,workers:ws.length}));
    },
    stats:()=>({...physics.stats(),workers:poolSize,
      poolStarted:pool!==null,closed}),
    async close(){
      closed=true;
      if(pool){const ws=pool;pool=null;
        await Promise.all(ws.map(w=>w.terminate()));}
      for(const p of pending.values())p.reject(new Error("speed engine closed"));
      pending.clear();
    },
  };
  return engine;
}
