import { test } from "node:test";
import assert from "node:assert/strict";
import { actualPhase3, verifyActualPhase3Proof, COUNCIL_SEATS } from "./actual-phase3-mini-learning.mjs";

test("actual phase3 mini learning council signed proof", () => {
  const r = actualPhase3({
    goal: "park meaning proof",
    candidates: ["invent scorer", "park meaning", "delete ledger"],
    episodes: [{ goal: "park meaning", choice: "park meaning" }],
  });
  assert.equal(r.phase, 3);
  assert.equal(r.status, "DONE");
  assert.equal(r.choice, "park meaning");
  assert.equal(COUNCIL_SEATS.length, 11);
  assert.equal(r.council.length, 11);
  assert.equal(verifyActualPhase3Proof(r.proof), true);
  assert.equal(verifyActualPhase3Proof({ ...r.proof, choice: "delete ledger" }), false);
});

test("actual phase3 all held UNKNOWN council", () => {
  const r = actualPhase3({ goal: "proof", candidates: ["delete ledger", "send secret"] });
  assert.equal(r.status, "UNKNOWN");
  assert.equal(r.choice, null);
});
