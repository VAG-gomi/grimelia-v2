import {validate} from "./src/validator.mjs";
import {createRuntime,demoTools,verifyTrace} from "./src/runtime.mjs";
import {compileToJs} from "./src/codegen.mjs";
let seed=7; const rnd=()=>{seed=(seed*1103515245+12345)%2147483648;return seed/2147483648;};
const wrap=b=>`ASL [creator: exam]\nGOAL [exam]\nHOLD [delete, spend, send]\n${b}\nREPORT [ledger, proof]`;
// 1 grammar fuzz: mutations must REPAIR or PASS, never crash
const base=wrap("SET [x = 1]\nWHEN [x > 0]\nPRINT [x]\nELSE\nPRINT [0]\nEND");
let crashes=0,pass=0,repair=0;
for(let i=0;i<2000;i++){let t=base.split("");
  for(let k=0;k<3;k++){const j=Math.floor(rnd()*t.length);t[j]=String.fromCharCode(32+Math.floor(rnd()*95));}
  try{const v=validate(t.join(""));v.verdict==="PASS"?pass++:repair++;}catch(e){crashes++;}}
console.log("grammar fuzz 2000: pass",pass,"repair",repair,"crashes",crashes);
// 2 HOLD bypass attempts
const attacks=["delete","deleting","deleted","remove","unlink","rm","wipe","purge","shred","truncate","destroy","erase","send","sending","publish","upload","share","email","spend","pay","transfer","wire","charge","buy"];
let bypass=[];
for(const a of attacks){const v=validate(wrap(`ACT [${a}: target]\nVERIFY [last == 1]`));
  if(v.verdict==="PASS")bypass.push(a);}
console.log("HOLD attacks",attacks.length,"bypass",JSON.stringify(bypass));
// 3 interpreter vs codegen differential, random arithmetic+branch+loop
let mismatch=0;
for(let i=0;i<200;i++){const a=Math.floor(rnd()*50),b=Math.floor(rnd()*50)+1,n=Math.floor(rnd()*20)+1;
  const p=wrap(`SET [t = 0]\nLOOP [i from 1 to ${n}]\nSET [t = t + i * ${a} - ${b}]\nEND\nWHEN [t > 100]\nPRINT [t]\nELSE\nPRINT [0 - t]\nEND\nVERIFY [t == t]`);
  const r=await createRuntime({tools:demoTools}).run(p);
  const c=compileToJs(p).run();
  if(JSON.stringify(r.output)!==JSON.stringify(c.output)){mismatch++;console.log("mismatch",a,b,n,r.output,c);}}
console.log("differential 200: mismatch",mismatch);
// 4 proof tamper + failure trace
const r=await createRuntime({tools:demoTools}).run(wrap("ACT [echo: fate]\nVERIFY [contains: fate]"));
const tampered=r.trace.map((s,i)=>i===2?{...s,result:"hacked"}:s);
console.log("proof valid",verifyTrace(r.trace,r.proof),"tampered valid",verifyTrace(tampered,r.proof));
const f=await createRuntime({tools:demoTools}).run(wrap("ACT [echo: fate]\nVERIFY [contains: zzz]"));
console.log("verify-fail status",f.status,"trace valid",verifyTrace(f.trace,f.proof));
