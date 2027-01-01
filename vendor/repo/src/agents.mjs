import {createRuntime,verifyTrace,classifyTool} from "./runtime.mjs";
// Two agents: A delegates to B; B runs its own program under its own HOLD;
// A accepts the result only if B's trace proof verifies. Trust = proof, not claim.
export function createAgent(name,opts={}){
  const rt=createRuntime(opts);
  return {name,run:text=>rt.run(text),snapshot:rt.snapshot,restore:rt.restore};
}
export function delegateTo(agent,programFor){
  return classifyTool(async(args)=>{
    const program=typeof programFor==="function"?programFor(args):programFor;
    const r=await agent.run(program);
    if(r.status!=="DONE")throw new Error(`${agent.name} status ${r.status}: ${r.reason||""}`);
    if(!verifyTrace(r.trace)||r.trace[r.trace.length-1]?.hash!==r.proof)
      throw new Error(`${agent.name} proof does not verify`);
    const last=r.results[r.results.length-1];
    return last?last.result:"done";
  },["delegate"]);
}
export function createTwoAgents({toolsA={},toolsB={},programB}={}){
  const b=createAgent("agent-b",{tools:toolsB});
  const a=createAgent("agent-a",{tools:toolsA,delegates:{helper:delegateTo(b,programB)}});
  return {a,b};
}
