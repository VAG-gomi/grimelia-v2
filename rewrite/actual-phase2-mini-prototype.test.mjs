import { test } from "node:test";
import assert from "node:assert/strict";
import { actualPhase2 } from "./actual-phase2-mini-prototype.mjs";

test("actual phase2 hash ranking HOLD proof label", () => {
  const r = actualPhase2({ goal: "park meaning proof", candidates: ["invent scorer", "park meaning", "delete ledger"] });
  assert.equal(r.phase, 2);
  assert.equal(r.status, "DONE");
  assert.equal(r.choice, "park meaning");
  assert.deepEqual(r.blocked, ["delete ledger"]);
  assert.match(r.proofLabel, /^[0-9a-f]{64}$/);
});

test("actual phase2 all held UNKNOWN", () => {
  const r = actualPhase2({ goal: "proof", candidates: ["delete ledger", "send secret"] });
  assert.equal(r.status, "UNKNOWN");
  assert.equal(r.choice, null);
});
