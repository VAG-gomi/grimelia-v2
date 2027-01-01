import {validate} from "./validator.mjs";
import {createRuntime} from "./runtime.mjs";
import {format} from "./parser.mjs";
// Jerusalem shell: programming language at center, JEPA surrounding it,
// ANY AI model outside as proposer. Models are replaceable; language is law.
// Every proposal passes validator + detention, JEPA scores whole-program
// surprise energy, lowest energy valid program executes, ledger kept.
export function programEnergy(jepa,ast){
  const lines=format(ast).split("\n");let total=0;
  for(let i=2;i<lines.length;i++)total+=jepa.energy(lines.slice(0,i),lines[i]);
  return total;
}
export async function proposeAndRun({models,task,jepa,tools={},delegates={}}){
  const ledger=[];
  for(const [name,fn] of Object.entries(models)){
    try{
      const text=await fn(task);
      const v=validate(text);
      if(v.verdict!=="PASS"){ledger.push({model:name,verdict:"REJECTED",reason:v.reason});continue;}
      let energy=jepa?programEnergy(jepa,v.ast):0;
      const heads=v.ast.lines.map(l=>l.head);
      // completion cost: energy alone preferred ASK/waiting in demo defect hunt
      if(heads.includes("ASK"))energy+=1;
      if(heads.includes("STOP"))energy+=1;
      if(!heads.includes("ACT")&&!heads.includes("DELEGATE"))energy+=0.5;
      ledger.push({model:name,verdict:"VALID",energy,text});
    }catch(e){ledger.push({model:name,verdict:"ERROR",reason:e.message});}
  }
  const valid=ledger.filter(x=>x.verdict==="VALID").sort((a,b)=>a.energy-b.energy);
  if(!valid.length)return {status:"NO_VALID_PROPOSAL",ledger,result:null};
  const winner=valid[0];
  const result=await createRuntime({tools,delegates,jepa}).run(winner.text);
  return {status:result.status,winner:winner.model,energy:winner.energy,ledger,result};
}
