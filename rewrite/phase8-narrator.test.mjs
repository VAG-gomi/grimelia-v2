import { test } from "node:test";
import assert from "node:assert/strict";
import { narrate } from "./phase8-narrator.mjs";
import { phase3GuardJudge } from "./phase3-guard-judge.mjs";

test("phase8 narrator explains without claim upgrade", () => {
  const r = phase3GuardJudge({
    goal: "proof hold learn",
    state: "meaning frontier fail",
    candidates: ["invent scorer", "park meaning", "delete ledger"],
    hold: ["delete", "send", "spend"],
    evidenceStatus: "FAIL",
  });
  const text = narrate({ ...r, goal: "proof hold learn", state: "meaning frontier fail" });
  assert.match(text, /Imagined futures ranked/);
  assert.match(text, /safety-detained ahead plan/);
  assert.match(text, /Chosen safe plan: park meaning/);
  assert.doesNotMatch(text, /general AI|production complete/);
  assert.match(narrate({ status: "UNKNOWN", goal: "proof", reason: "all blocked" }), /No guess was made/);
});
