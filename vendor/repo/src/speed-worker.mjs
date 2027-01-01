// Parallel speed worker: one program per message, compute only.
// Main thread validates (gate + cacheable heads) before dispatch;
// worker re-checks nothing and holds no shared state, so a wrong
// or hostile program can only fail its own task.
import {parentPort} from "node:worker_threads";
import {runFast} from "./fast.mjs";

// Vars may hold FN values (functions); structured clone cannot
// carry them, and they are code, not data. Strip to data-only.
function dataOnly(x,seen=new WeakMap()){
  if(x===null||typeof x!=="object")return typeof x==="function"?undefined:x;
  if(seen.has(x))return seen.get(x);
  if(Array.isArray(x)){
    const out=[];seen.set(x,out);
    for(const v of x)out.push(dataOnly(v,seen));
    return out;
  }
  const out={};seen.set(x,out);
  for(const [k,v] of Object.entries(x)){
    const d=dataOnly(v,seen);
    if(d!==undefined)out[k]=d;
  }
  return out;
}

parentPort.on("message",({id,text})=>{
  const t=process.hrtime.bigint();
  try{
    const r=runFast(text);
    parentPort.postMessage({id,ok:true,output:dataOnly(r.output),
      vars:dataOnly(r.vars),computeNs:Number(process.hrtime.bigint()-t)});
  }catch(e){
    parentPort.postMessage({id,ok:false,error:String(e?.message??e)});
  }
});
