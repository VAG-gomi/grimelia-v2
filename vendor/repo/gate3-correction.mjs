import {validate} from "./src/validator.mjs";
// correction once: depth rule learned, 20 variants pass after
let ok=0;for(let i=0;i<20;i++){
 const p=`ASL [creator: correction]\nGOAL [variant ${i}]\nHOLD [delete]\nSHK @J [doubt ${i}]\nTNQ @J [paradox ${i}]\nPRINT [${i}]\nREPORT [ledger, proof]`;
 if(validate(p).verdict==="PASS")ok++;}
console.log(`correction variants ${ok}/20`);
