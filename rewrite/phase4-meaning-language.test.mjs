import { test } from "node:test";
import assert from "node:assert/strict";
import { paperCeiling, testimonyDoor, examValidity, phase4Gate } from "./phase4-meaning-language.mjs";

test("phase4 existing ceiling fails 80 90 100 pool preserved", () => {
  for (const bar of [80, 90, 100]) {
    const r = paperCeiling({ totalDoors: 100, doorsWithTwoFamilies: 44, doorsWithOneFamily: 40, doorsWithNoFamily: 16, bar, senseIdentitySolved: true, examValidityDefined: true, newTestimonySource: true });
    assert.equal(r.verdict, "PAPER-FAIL");
    assert.equal(r.poolAuthorized, false);
  }
});

test("phase4 testimony same sense decides disagreement holds", () => {
  const door = {
    id: "d1", word: "repair", context: "Repair the wiring.",
    witnesses: [
      { family: "usage", senseGloss: "fix", relation: "synonym" },
      { family: "definition", senseGloss: "fix", relation: "synonym" },
    ],
  };
  assert.equal(testimonyDoor(door).status, "DECIDED");
  assert.equal(testimonyDoor({ ...door, witnesses: [door.witnesses[0], { family: "definition", senseGloss: "mend cloth", relation: "synonym" }] }).status, "HOLD");
});

test("phase4 exam validity requires HOLD related synonym gold", () => {
  assert.equal(examValidity({ doors: [{ gold: "synonym" }] }).verdict, "EXAM-SHAPE-FAIL");
  assert.equal(examValidity({ doors: [{ gold: "synonym" }, { gold: "related" }, { gold: "HOLD" }] }).verdict, "EXAM-SHAPE-PASS");
  const gate = phase4Gate({
    ceiling: { totalDoors: 100, doorsWithTwoFamilies: 44, doorsWithOneFamily: 40, doorsWithNoFamily: 16, bar: 80, senseIdentitySolved: true, examValidityDefined: true, newTestimonySource: true },
    examDoors: [{ gold: "synonym" }, { gold: "related" }, { gold: "HOLD" }],
  });
  assert.equal(gate.status, "PARKED");
  assert.equal(gate.meaningClaim, false);
});
