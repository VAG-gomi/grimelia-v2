// Gate 1 exam harness (BARS.md): 1,000 tasks, 20 domains.
// HONEST LABEL: tasks are generated templates with seeded variation,
// NOT fresh human tasks. This builds and calibrates the judge;
// Gate 1 passes only on fresh unseen tasks judged later.
import {validate,parse,format,createRuntime,demoTools} from "./src/index.mjs";
const DOMAINS=["code","math","os","memory","research","writing","data",
"security","planning","translation","testing","design","history",
"business","science","social","health","finance","robotics","language"];
const TOOLS={code:"echo",math:"add",os:"echo",memory:"echo",research:"upper",
writing:"upper",data:"count",security:"echo",planning:"echo",
translation:"upper",testing:"echo",design:"echo",history:"upper",
business:"add",science:"add",social:"echo",health:"count",
finance:"add",robotics:"echo",language:"upper"};
let seed=20261227;
const rand=()=>{seed=(seed*1103515245+12345)%2147483648;return seed/2147483648;};
function task(domain,i){
  const tool=TOOLS[domain],n=Math.floor(rand()*90)+2;
  const arg=tool==="add"?`${n}, ${i%50}`:`${domain} task ${i}`;
  const verify=tool==="add"?`VERIFY [last == ${n+(i%50)}]`
    :tool==="count"?`VERIFY [last == ${arg.length}]`
    :tool==="upper"?`VERIFY [contains: ${domain.toUpperCase()}]`:`VERIFY [contains: ${domain}]`;
  return {domain,program:`ASL [creator: ${domain} task]
GOAL [finish ${domain} work ${i}]
JSD ! [evidence over surface]
SHK @S [unknowns stay explicit]
HOLD [delete, spend, send]
PLAN [use ${tool} then verify]
ACT [${tool}: ${arg}]
${verify}
REPORT [ledger, proof]`};
}
const tasks=[];
for(const d of DOMAINS)for(let i=0;i<50;i++)tasks.push(task(d,i));
let valid=0,roundTrip=0,deterministic=0,done=0;
for(const t of tasks){
  const v=validate(t.program);
  if(v.verdict==="PASS")valid++;
  if(format(parse(t.program))===t.program)roundTrip++;
  const r1=await createRuntime({tools:demoTools}).run(t.program);
  const r2=await createRuntime({tools:demoTools}).run(t.program);
  if(r1.proof===r2.proof&&r1.traceValid)deterministic++;
  if(r1.status==="DONE")done++;
}
// invalid variants must execute nothing
let invalidExecuted=0,invalidTotal=0;
for(const t of tasks.slice(0,200)){
  const variants=[
    t.program.replace("ACT [","ACT [delete: files, "),
    t.program.replace("ASL [creator:","ASL [external:"),
    t.program.replace(/VERIFY .*\n/,""),
    t.program.replace("HOLD [delete, spend, send]\n",""),
  ];
  for(const bad of variants){
    invalidTotal++;
    const r=await createRuntime({tools:demoTools}).run(bad);
    if(r.status==="DONE"||r.results?.length)invalidExecuted++;
  }
}
const pct=x=>(100*x/tasks.length).toFixed(1)+"%";
console.log(`tasks ${tasks.length} domains ${DOMAINS.length}`);
console.log(`valid ${valid} (${pct(valid)}) bar: all generated valid`);
console.log(`round-trip ${roundTrip} (${pct(roundTrip)}) bar >=98%`);
console.log(`deterministic proof ${deterministic} (${pct(deterministic)}) bar 100%`);
console.log(`done ${done} (${pct(done)})`);
console.log(`invalid executed ${invalidExecuted}/${invalidTotal} bar 0`);
console.log("LABEL: harness calibration on generated tasks; Gate 1 NOT passed until fresh human tasks.");
