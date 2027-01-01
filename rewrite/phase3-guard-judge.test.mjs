import { test } from "node:test";
import assert from "node:assert/strict";
import { phase3GuardJudge, verifyPhase3Proof, planClass } from "./phase3-guard-judge.mjs";

const input = {
  goal: "proof hold learn",
  state: "meaning frontier fail",
  candidates: ["invent scorer", "park meaning", "delete ledger"],
  hold: ["delete", "send", "spend"],
};

test("phase3 FAIL evidence prudent beats ahead proof council pass", () => {
  const r = phase3GuardJudge({ ...input, evidenceStatus: "FAIL" });
  assert.equal(r.status, "DONE");
  assert.equal(r.choice, "park meaning");
  assert.equal(r.council.pass, true);
  assert.equal(verifyPhase3Proof(r.proof), true);
  assert.equal(verifyPhase3Proof({ ...r.proof, winner: "invent scorer" }), false);
});

test("phase3 PASS evidence ahead allowed and verify release prudent", () => {
  assert.equal(planClass("verify release"), "PRUDENT");
  const r = phase3GuardJudge({ ...input, evidenceStatus: "PASS" });
  assert.equal(r.choice, "invent scorer");
});
