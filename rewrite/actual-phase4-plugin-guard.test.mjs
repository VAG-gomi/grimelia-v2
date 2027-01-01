import { test } from "node:test";
import assert from "node:assert/strict";
import { actualPhase4PluginGuard, actualPhase4ChainGate } from "./actual-phase4-plugin-guard.mjs";

test("actual phase4 plugin guard surface", () => {
  const r = actualPhase4PluginGuard({
    goal: "proof hold learn",
    state: "meaning frontier fail",
    candidates: ["invent scorer", "park meaning", "delete ledger"],
    hold: ["delete", "send", "spend"],
    evidenceStatus: "FAIL",
  });
  assert.equal(r.phase, 4);
  assert.equal(r.surface, "plugin-guard");
  assert.equal(r.choice, "park meaning");
});

test("actual phase4 true chain gate parked phase5 not authorized", () => {
  const r = actualPhase4ChainGate({
    ceiling: { totalDoors: 100, doorsWithTwoFamilies: 44, doorsWithOneFamily: 40, doorsWithNoFamily: 16, bar: 80, senseIdentitySolved: true, examValidityDefined: true, newTestimonySource: true },
    examDoors: [{ gold: "synonym" }, { gold: "related" }, { gold: "HOLD" }],
  });
  assert.equal(r.status, "PARKED");
  assert.equal(r.phase5Authorized, false);
  assert.equal(r.poolAuthorized, false);
  assert.match(r.exitBar, /100\/100/);
});
