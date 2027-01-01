import { test } from "node:test";
import assert from "node:assert/strict";
import { decideContextDoor, scoreContextDoors, paperCeiling } from "./section5-context-door.mjs";

const base = {
  word: "bank",
  context: "He sat on the bank of the river.",
  senseGloss: "river edge",
  gold: "DONE",
  familyA: { source: "usage", senseGloss: "river edge", relation: "related" },
  familyB: { source: "definition", senseGloss: "river edge", relation: "related" },
};

test("section5 context door agreement and controls", () => {
  assert.equal(decideContextDoor(base).status, "DONE");
  assert.equal(decideContextDoor(base).relatedNotSynonym, true);
  assert.equal(decideContextDoor({ ...base, oracleSuffix: "bank.n.01" }).reason, "oracle-suffix-forbidden");
  assert.equal(decideContextDoor({ ...base, familyB: { ...base.familyB, senseGloss: "money house" } }).reason, "sense-disagreement");
  assert.equal(decideContextDoor({ ...base, gold: "HOLD" }).reason, "hold-gold");
  const score = scoreContextDoors([base, { ...base, gold: "HOLD" }, { ...base, context: "" }]);
  assert.deepEqual(
    { denominator: score.denominator, correct: score.correct, wrong: score.wrong, poolAuthorized: score.poolAuthorized },
    { denominator: 3, correct: 2, wrong: 0, poolAuthorized: false },
  );
  assert.equal(paperCeiling({ doors: 100, familyACoverage: 0.67, familyBCoverage: 0.9, agreementRate: 1 }).canReach80, false);
  assert.equal(paperCeiling({ doors: 100, familyACoverage: 0.95, familyBCoverage: 0.95, agreementRate: 0.96 }).canReach90, true);
});
