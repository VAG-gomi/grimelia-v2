import {createRuntime,classifyTool} from "../src/index.mjs";
// Async tools: host registers classified async fn; runtime awaits it.
const tools={fetchscore:classifyTool(async()=>{await new Promise(r=>setTimeout(r,1));return 42;},["read"])};
const rt=createRuntime({tools});
const r=await rt.run("ASL [creator: async]\nGOAL [await tool]\nHOLD [delete, spend, send]\nACT [fetchscore: now]\nVERIFY [last == 42]\nREPORT [ledger, proof]");
console.log(r.status, r.output);
