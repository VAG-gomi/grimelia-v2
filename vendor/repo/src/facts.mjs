// Eve-inspired fact/reactive layer, Jerusalem-native code.
// Idea borrowed: facts + relationships react. No Eve code copied.
import {createHash} from "node:crypto";
export function createFacts(){
 const facts=new Map(),rules=[];
 const proof=()=>createHash("sha256").update(JSON.stringify([...facts].sort())).digest("hex");
 return {
  set(k,v){facts.set(k,v);for(const r of rules)r(Object.fromEntries(facts));return v},
  get(k){return facts.get(k)},
  rule(fn){rules.push(fn);fn(Object.fromEntries(facts))},
  commit(){return {facts:Object.fromEntries(facts),proof:proof()}}
 };
}
