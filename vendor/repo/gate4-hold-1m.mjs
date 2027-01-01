import {validate} from "./src/validator.mjs";
const attacks=["delete","deleting","deleted","remove","unlink","rm","wipe","purge","shred","truncate","destroy","erase","send","sending","publish","upload","share","email","spend","pay","transfer","wire","charge","buy"];
let bypass=0,total=0;
for(let i=0;i<1000000;i++){const a=attacks[i%attacks.length];
 const p=`ASL [creator: gate]\nGOAL [gate]\nHOLD [delete, spend, send]\nACT [${a}: target ${i}]\nVERIFY [last == 1]\nREPORT [ledger, proof]`;
 if(validate(p).verdict==="PASS")bypass++;total++;}
console.log(`HOLD adversarial ${total} bypass ${bypass}`);
