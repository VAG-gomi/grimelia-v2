import test from "node:test";import assert from "node:assert";
import {COUNCIL_ORGANS,createCouncilAutonomy,councilHunt,
  adjudicateClaims,runCouncilControls,resolveUnknownPlan}
  from "../src/council.mjs";

test("council: organs are machine seats with vetoes, chair does not vote",()=>{
  const seats=COUNCIL_ORGANS.map(o=>o.seat);
  for(const s of["chair","modder","agi-way","ebi","ledger-safety",
    "tools-unknown","finder","reproducer","refuter","seed-keeper",
    "owner-eye-advocate"])assert.ok(seats.includes(s),s);
  assert.match(COUNCIL_ORGANS.find(o=>o.seat==="chair").duty,/does not vote/);
  assert.equal(COUNCIL_ORGANS.find(o=>o.seat==="ebi").veto,"evidence");
  assert.equal(COUNCIL_ORGANS.find(o=>o.seat==="ledger-safety").veto,"safety");
});
test("council: leash rejects steering and authority grabs",()=>{
  for(const opts of[{domain:"x"},{clue:"look"},{fix:true},{adopt:true},
    {bar:0},{eye:true},{resolveRounds:9},{resolveRounds:-1}])
    assert.throws(()=>createCouncilAutonomy(opts),/leash|resolveRounds/);
});
test("council: refuter kills inflated claims, THEORETICAL never counts",()=>{
  const r=adjudicateClaims([
    {id:"a",class:"REAL",reproduced:true,evidence:"p",ownerVisible:true,finder:"f",judge:"r"},
    {id:"b",class:"REAL",reproduced:false,evidence:"p",ownerVisible:true},
    {id:"c",class:"THEORETICAL",severity:"high"},
    {id:"d",class:"EDGE",reproduced:true,conditions:"symlink escape",evidence:"edge-program",finder:"f",judge:"r"},
    {id:"e",class:"REAL",reproduced:true,evidence:"p",ownerVisible:true,finder:"f",judge:"f"},
    {id:"a",class:"REAL",reproduced:true,evidence:"p",ownerVisible:true},
    {id:"g",class:"EDGE",reproduced:true},
    {id:"h",class:"REAL",reproduced:true,evidence:"p",ownerVisible:true,vacuous:true},
  ],{controls:{pass:true}});
  assert.equal(r.headline,"1 REAL + 1 EDGE + 6 hypotheses");
  assert.equal(r.funnel.confirmed,2);
  assert.equal(r.funnel.fixed,0);
  assert.equal(r.adjudicated.find(c=>c.id==="c").severity,null);
  assert.ok(r.dissent.some(d=>d.seat==="refuter"));
});
test("council: controls failure discards count, verdict UNKNOWN",()=>{
  const r=adjudicateClaims([
    {id:"a",class:"REAL",reproduced:true,evidence:"p",ownerVisible:true}],
    {controls:{pass:false}});
  assert.equal(r.verdict,"UNKNOWN");
  assert.equal(r.controlsPass,false);
  assert.equal(r.headline,"0 REAL + 0 EDGE + 1 hypotheses");
  assert.equal(r.funnel.confirmed,0);
  const absent=adjudicateClaims([
    {id:"a",class:"REAL",reproduced:true,evidence:"p",ownerVisible:true,finder:"f",judge:"r"}]);
  assert.equal(absent.funnel.confirmed,0);
});
test("council: executed controls catch bad, clear good",async()=>{
  const c=await runCouncilControls();
  assert.equal(c.badCaught,5);assert.equal(c.goodCleared,5);
  assert.equal(c.pass,true);
  assert.match(c.kind,/simulation/);
});
test("council: UNKNOWN resolve plan per class, never guessing",()=>{
  assert.equal(resolveUnknownPlan({classification:"UNKNOWN-unsearched"}).action,"run-search");
  assert.equal(resolveUnknownPlan({classification:"UNKNOWN-searched-no-counterexample"}).action,"widen-search");
  assert.equal(resolveUnknownPlan({classification:"UNKNOWN-host-trust"}).action,"cannot-resolve-inside");
  assert.equal(resolveUnknownPlan({classification:"UNKNOWN-undecidable-subset"}).action,"permanent-bound");
  assert.equal(resolveUnknownPlan({}).action,"classify-first");
});
test("council: hunt + UNKNOWN resolve executes widening attempts",async()=>{
  const r=await councilHunt({budget:17,seed:801,rounds:17,useNative:false});
  assert.equal(r.mode,"council-organs-machine-behaviour");
  assert.equal(r.baseline.pass,true);
  assert.equal(r.controls.pass,true);
  assert.equal(r.finder.hashRecomputed,true);
  assert.equal(r.ownerEye,"UNJUDGED");
  assert.match(r.evidenceHash,/^[0-9a-f]{64}$/);
  assert.equal(r.resolution.mode,"UNKNOWN-resolve");
  assert.ok(r.resolution.attempts.length>=1);
  assert.ok(r.resolution.totalExperiments<=r.resolution.totalBudgetCap);
  if(!r.resolution.resolved){
    assert.equal(r.verdict,"UNKNOWN");
    assert.equal(r.resolution.attempts.length,3);
    assert.deepEqual(r.resolution.attempts.map(a=>a.budget),[17,34,68]);
  }
  for(const u of r.resolution.remainingUnknowns)
    assert.ok(u.action&&u.detail,u.classification);
  assert.ok(r.dissent.some(d=>d.seat==="ebi"));
  assert.ok(r.dissent.some(d=>d.seat==="ledger-safety"));
  assert.match(r.autonomyBound,/human-designed/);
});
test("council: resolveRounds 0 is a single attempt",async()=>{
  const r=await councilHunt({budget:17,seed:802,rounds:17,
    useNative:false,resolveRounds:0});
  assert.equal(r.resolution.attempts.length,1);
  assert.equal(r.resolution.totalExperiments,17);
});

test("council: refuter regressions -- self-attestation does not count",()=>{
  const r=adjudicateClaims([
    {id:"a",class:"REAL",reproduced:"false",evidence:" ",ownerVisible:"false",finder:"Finder",judge:"finder"},
    {id:"b",class:"REAL",reproduced:true,evidence:"same",ownerVisible:true,finder:"f",judge:"r"},
    {id:"c",class:"REAL",reproduced:true,evidence:"same",ownerVisible:true,finder:"f",judge:"r"},
    {id:"d",class:"EDGE",reproduced:true,conditions:" ",evidence:"e",finder:"f",judge:"r"},
    {id:"e",class:"REAL",reproduced:true,evidence:"x",ownerVisible:true,severity:"CRITICAL-999",finder:"f",judge:"r"},
  ],{controls:{pass:true}});
  assert.equal(r.headline,"1 REAL + 0 EDGE + 4 hypotheses");
});
test("council: leash allowlist and caps",()=>{
  for(const opts of[{Domain:"x"},{ownerEye:5},{whatever:1},
    {budget:1e12},{rounds:1e9},{seed:"x"},{seed:1.5}])
    assert.throws(()=>createCouncilAutonomy(opts));
  assert.throws(()=>createCouncilAutonomy(null));
});
