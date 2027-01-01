import test from "node:test";import assert from "node:assert";
import {investigateAutonomously,coverageMap,selectInvariant,INVARIANTS,UNKNOWN_TAXONOMY} from "../src/investigator.mjs";

test("autonomous: loop selects least-covered invariant itself",()=>{
  const prior={searchedSpace:Object.fromEntries(INVARIANTS.map(i=>[i.id,
    {experiments:i.id==="INV-PROOF"?0:500,families:{a:500}}])),findings:[]};
  const {selected}=selectInvariant(coverageMap(prior),1);
  assert.equal(selected.invariant,"INV-PROOF");
  assert.match(selected.reason,/unsearched/);
});
test("autonomous: clues/domain steering rejected",()=>{
  assert.throws(()=>investigateAutonomously({domain:"host"}),/selects its own/);
  assert.throws(()=>investigateAutonomously({invariant:"INV-HOST"}),/selects its own/);
  assert.throws(()=>investigateAutonomously({clue:"look at registry"}),/selects its own/);
});
test("autonomous: budgeted self-selected rounds, UNKNOWN map, hash",async()=>{
  const r=await investigateAutonomously({budget:30,seed:11,rounds:3,useC:false});
  assert.equal(r.mode,"autonomous-selection");
  assert.equal(r.experimentsRun,30);
  assert.equal(r.selectionLog.length,3);
  for(const s of r.selectionLog){
    assert.ok(INVARIANTS.some(i=>i.id===s.invariant));
    assert.ok(s.reason&&s.domain&&s.experimentsRun>0);}
  assert.match(r.evidenceHash,/^[0-9a-f]{64}$/);
  assert.ok(r.verdict==="CONFIRMED-FINDINGS"||r.verdict.startsWith("UNKNOWN-"));
  for(const u of r.unknowns){
    assert.ok(UNKNOWN_TAXONOMY.includes(u.classification),u.classification);
    assert.ok(u.reason&&u.nextExperiment&&u.cost&&u.expiry);}
  for(const f of r.findings){assert.equal(f.classification,"CONFIRMED");assert.equal(f.selectedByLoop,true);}
  assert.match(r.autonomyBound,/human-designed/);
});
test("autonomous: deterministic selection for same seed+prior",async()=>{
  const a=await investigateAutonomously({budget:20,seed:4,rounds:2,useC:false});
  const b=await investigateAutonomously({budget:20,seed:4,rounds:2,useC:false});
  assert.deepEqual(a.selectionLog.map(s=>s.invariant),b.selectionLog.map(s=>s.invariant));
  assert.equal(a.evidenceHash,b.evidenceHash);
});
