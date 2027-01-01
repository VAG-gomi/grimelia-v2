import test from "node:test";import assert from "node:assert";
import {investigate,INVARIANTS,UNKNOWN_TAXONOMY,shrink} from "../src/investigator.mjs";

test("investigator: budgeted run, searched map, UNKNOWN taxonomy, evidence hash",async()=>{
  const r=await investigate({budget:30,seed:7,useC:false});
  assert.equal(r.experimentsRun,30);
  assert.equal(r.invariants.length,INVARIANTS.length);
  for(const inv of INVARIANTS)assert.ok(r.searchedSpace[inv.id].experiments>0,inv.id);
  for(const u of r.unknowns){
    assert.ok(UNKNOWN_TAXONOMY.includes(u.classification),u.classification);
    assert.ok(u.reason&&u.nextExperiment&&u.cost&&u.expiry);}
  assert.match(r.evidenceHash,/^[0-9a-f]{64}$/);
  assert.ok(r.verdict==="CONFIRMED-FINDINGS"||r.verdict.startsWith("UNKNOWN-"));
  for(const f of r.findings)assert.equal(f.classification,"CONFIRMED");
});
test("investigator: deterministic for same seed",async()=>{
  const a=await investigate({budget:20,seed:3,useC:false});
  const b=await investigate({budget:20,seed:3,useC:false});
  assert.equal(a.evidenceHash,b.evidenceHash);
});
test("investigator: shrink minimises while predicate holds",async()=>{
  const prog="ASL [x]\nSET [a = 99]\nPRINT [a]\nPRINT [2]\nREPORT [ledger, proof]";
  const {program}=await shrink(prog,async p=>p.includes("PRINT [a]"));
  assert.ok(!program.includes("PRINT [2]"));
  assert.ok(program.includes("PRINT [a]"));
});
test("investigator: budget validated",async()=>{
  assert.throws(()=>investigate({budget:2}),/budget/);
});
test("investigator: expanded domains searched (mcp/import/concurrency/resource/jepa)",async()=>{
  const r=await investigate({budget:130,seed:5,useC:false});
  assert.equal(r.experimentsRun,130);
  for(const id of ["INV-MCP-DELEGATE","INV-IMPORT","INV-CONCURRENCY","INV-RESOURCE","INV-JEPA","INV-PACKAGE","INV-HOST","INV-LIVE-MCP","INV-BROWSER","INV-REGISTRY"]){
    assert.ok(r.searchedSpace[id].experiments>=5,id);
    assert.ok(Object.keys(r.searchedSpace[id].families).length>=2,id);}
  const unsearched=r.unknowns.find(u=>u.classification==="UNKNOWN-unsearched");
  assert.ok(!/MCP\/delegate pathways/.test(unsearched.reason));
  assert.ok(!/package manager/.test(unsearched.reason));
  assert.ok(!/live MCP/.test(unsearched.reason));
  assert.ok(!/browser/.test(unsearched.reason));
  assert.ok(!/registry/.test(unsearched.reason));
});
