import {compileToJs} from "./codegen.mjs";
// Runtime (interpreter/tools) loads lazily in runAuto's fallback so
// the cold fast path parses only the codegen chain.
const cache=new Map();
export function runFast(text){
  // A10: a text-keyed cache cannot see imported files change, so
  // IMPORT programs always compile fresh (compileToJs reads fresh).
  if(/^\s*IMPORT\b/m.test(text))return compileToJs(text).run();
  let c=cache.get(text);if(!c){c=compileToJs(text);cache.set(text,c)}return c.run();
}
export async function runAuto(text){
 try{const r=runFast(text);return {route:"fast",output:r.output,vars:r.vars}}
 catch(e){const {createRuntime,demoTools}=await import("./runtime.mjs");
   const r=await createRuntime({tools:demoTools}).run(text);return {route:"runtime",...r}}
}
// Warm until JIT tier-up (measured: ~50 reps to parity on loop
// shapes); stop early if one run is already expensive.
export function warmFast(texts){
  // Two passes: warming a later program can deopt an earlier one
  // (shared V8 feedback); a short re-warm restores tier-up.
  for(const reps of [120,30]){
    for(const t of texts){
      try{
        const start=performance.now();
        for(let i=0;i<reps;i++){runFast(t);if(performance.now()-start>500)break;}
      }catch{}
    }
  }
  return cache.size;
}
