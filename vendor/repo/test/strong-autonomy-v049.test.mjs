import test from "node:test";import assert from "node:assert";
import {synthesizeInvariants,investigateStrongly,INVARIANTS,
  UNKNOWN_TAXONOMY} from "../src/investigator.mjs";

test("strong: loop invents invariants outside human catalogue",()=>{
  const invented=synthesizeInvariants({seed:1});
  assert.ok(invented.length>=13);
  const catIds=new Set(INVARIANTS.map(i=>i.id));
  const catDomains=new Set(INVARIANTS.map(i=>i.domain));
  for(const inv of invented){
    assert.equal(inv.inventedByLoop,true);
    assert.ok(!catIds.has(inv.id),inv.id);
    assert.ok(!catDomains.has(inv.domain),inv.domain);
    assert.ok(inv.statement&&inv.falsifier&&inv.surface&&inv.relation);
  }
  // deterministic synthesis for same seed
  assert.deepEqual(synthesizeInvariants({seed:1}).map(i=>i.id),
    invented.map(i=>i.id));
});
test("strong: steering domain/invariant/relation/surface/clue rejected",()=>{
  for(const opts of[{domain:"x"},{invariant:"INV-HOST"},
    {relation:"determinism"},{surface:"runtime"},{clue:"look at native"},
    {priorCoverage:[]},{target:"native"},{hint:"format"}])
    assert.throws(()=>investigateStrongly(opts),/invents and selects its own/);
});
test("strong: budgeted self-invented rounds, UNKNOWN map, hash",async()=>{
  const r=await investigateStrongly({budget:34,seed:11,rounds:17,
    useNative:false});
  assert.equal(r.mode,"strong-autonomous-synthesis");
  assert.equal(r.experimentsRun,34);
  assert.equal(r.selectionLog.length,17);
  assert.ok(r.inventedInvariants.length>=13);
  for(const s of r.selectionLog){
    assert.ok(r.inventedInvariants.some(i=>i.id===s.invariant));
    assert.match(s.reason,/loop-instantiated/);
  }
  assert.match(r.evidenceHash,/^[0-9a-f]{64}$/);
  assert.ok(r.verdict==="CONFIRMED-FINDINGS"||r.verdict.startsWith("UNKNOWN-"));
  for(const u of r.unknowns){
    assert.ok(UNKNOWN_TAXONOMY.includes(u.classification),u.classification);
    assert.ok(u.reason&&u.nextExperiment&&u.cost&&u.expiry);
  }
  for(const f of r.findings){
    assert.equal(f.classification,"CONFIRMED");
    assert.equal(f.inventedByLoop,true);
    assert.equal(f.selectedByLoop,true);
  }
  assert.match(r.autonomyBound,/human-designed/);
});
test("strong: deterministic selection for same seed",async()=>{
  const a=await investigateStrongly({budget:17,seed:4,rounds:17,
    useNative:false});
  const b=await investigateStrongly({budget:17,seed:4,rounds:17,
    useNative:false});
  assert.deepEqual(a.selectionLog.map(s=>s.invariant),
    b.selectionLog.map(s=>s.invariant));
});
