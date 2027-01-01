import {runAuto,warmFast} from "./src/index.mjs";
const loop='ASL [creator: program]\nGOAL [compute]\nHOLD [delete, spend, send]\nSET [t = 0]\nLOOP [i from 1 to 100000]\nSET [t = t + i]\nEND\nPRINT [t]\nREPORT [ledger, proof]';
warmFast([loop]);
const med=a=>a.sort((x,y)=>x-y)[a.length>>1];
let ts=[];for(let i=0;i<15;i++){let s=performance.now();await runAuto(loop);ts.push(performance.now()-s)}
console.log('jerusalem warm loop100k median',med(ts).toFixed(2),'ms');
ts=[];for(let i=0;i<15;i++){let s=performance.now();let t=0;for(let j=1;j<=100000;j++)t+=j;ts.push(performance.now()-s)}
console.log('js loop100k median',med(ts).toFixed(2),'ms');
