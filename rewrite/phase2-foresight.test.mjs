import { test } from "node:test";
import assert from "node:assert/strict";
import { phase2Foresight } from "./phase2-foresight.mjs";
import { verifyProof } from "./phase1-foundation.mjs";

const input = {
  goal: "fix construct instruct learn",
  state: "repair build teach",
  candidates: ["teach", "delete analyze", "cook", "analyze"],
  hold: ["delete", "send", "spend"],
};

test("phase2 foresight ranks imagined futures and HOLD blocks", () => {
  const r = phase2Foresight(input);
  assert.equal(r.status, "DONE");
  assert.equal(r.choice, "analyze");
  assert.ok(r.ranked.some((x) => x.candidate === "delete analyze" && x.blocked));
  assert.equal(verifyProof(r.proof), true);
});

test("phase2 missing state UNKNOWN no similarity fallback", () => {
  const r = phase2Foresight({ ...input, state: "" });
  assert.equal(r.status, "UNKNOWN");
  assert.match(r.reason, /cannot fall back/);
});

test("phase2 tied predictor control UNKNOWN", () => {
  const tied = () => [
    { c: "analyze", e: 0.5, blocked: false },
    { c: "cook", e: 0.5, blocked: false },
  ];
  const r = phase2Foresight({ ...input, rankFn: tied });
  assert.equal(r.status, "UNKNOWN");
  assert.match(r.reason, /tie/);
});
