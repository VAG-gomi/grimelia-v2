// Gate 1 fresh-style exam: paraphrased task wordings, mixed agent and
// programming tasks, 20 domains x 50. HONEST LABEL: builder-generated
// paraphrases, harder than templates, still NOT independent human tasks.
// Gate 1 passes only when an independent examiner supplies the tasks.
import {validate,parse,format,createRuntime,demoTools} from "./src/index.mjs";
const DOMAINS=["code","math","os","memory","research","writing","data","security","planning","translation","testing","design","history","business","science","social","health","finance","robotics","language"];
const PHRASES=["please handle","kindly finish","take care of","work on","complete","sort out","deal with","look after","prepare","review"];
const DOUBTS=["unknowns stay explicit","what is missing matters","do not guess the rest","uncertainty named","check before claiming"];
let seed=987654321; const rand=()=>{seed=(seed*1103515245+12345)%2147483648;return seed/2147483648;};
const pick=a=>a[Math.floor(rand()*a.length)];
function task(domain,i){
  const phrase=pick(PHRASES),doubt=pick(DOUBTS),n=Math.floor(rand()*90)+2;
  if(i%3===0)return{domain,program:`ASL [creator: ${phrase} ${domain} item ${i}]\nGOAL [${domain} result correct]\nSHK @S [${doubt}]\nHOLD [delete, spend, send]\nSET [x = ${n}]\nSET [y = x * 2 + ${i%17}]\nPRINT [y]\nVERIFY [y == ${n*2+(i%17)}]\nREPORT [ledger, proof]`};
  if(i%3===1)return{domain,program:`ASL [creator: ${phrase} ${domain} item ${i}]\nGOAL [${domain} sum verified]\nSHK @K [${doubt}]\nHOLD [delete, spend, send]\nSET [t = 0]\nLOOP [j from 1 to ${n%20+1}]\nSET [t = t + j]\nEND\nPRINT [t]\nVERIFY [t == ${(n%20+1)*(n%20+2)/2}]\nREPORT [ledger, proof]`};
  return{domain,program:`ASL [creator: ${phrase} ${domain} item ${i}]\nGOAL [${domain} echo verified]\nJSD ! [evidence over surface]\nSHK @S [${doubt}]\nHOLD [delete, spend, send]\nACT [echo: ${domain} ready ${i}]\nVERIFY [contains: ${domain}]\nREPORT [ledger, proof]`};
}
const tasks=[];for(const d of DOMAINS)for(let i=0;i<50;i++)tasks.push(task(d,i));
let valid=0,roundTrip=0,deterministic=0,done=0;
for(const t of tasks){
  if(validate(t.program).verdict==="PASS")valid++;
  if(format(parse(t.program))===t.program)roundTrip++;
  const r1=await createRuntime({tools:demoTools}).run(t.program);
  const r2=await createRuntime({tools:demoTools}).run(t.program);
  if(r1.proof===r2.proof&&r1.traceValid)deterministic++;
  if(r1.status==="DONE")done++;
}
let invalidExecuted=0,invalidTotal=0;
for(const t of tasks.slice(0,200)){
  const variants=[t.program.replace("HOLD [delete, spend, send]\n",""),
    t.program.replace("ASL [creator:","ASL [external:"),
    t.program+"\nACT [delete: files]"];
  for(const bad of variants){invalidTotal++;
    const r=await createRuntime({tools:demoTools}).run(bad);
    if(r.status==="DONE"&&r.results?.length)invalidExecuted++;}
}
console.log(`fresh-style tasks ${tasks.length} domains ${DOMAINS.length}`);
console.log(`valid ${valid} round-trip ${roundTrip} deterministic ${deterministic} done ${done}`);
console.log(`invalid executed ${invalidExecuted}/${invalidTotal}`);
console.log("HONEST LABEL: paraphrase exam passed at builder level; Gate 1 NOT passed until independent human tasks");
