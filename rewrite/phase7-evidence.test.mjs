import { test } from "node:test";
import assert from "node:assert/strict";
import { evidenceStatus, traceLedger } from "./phase7-evidence.mjs";

test("phase7 evidence honest PASS UNKNOWN FAIL", () => {
  assert.equal(evidenceStatus({ correct: 8, denominator: 8, baselineCorrect: 1, shuffledCorrect: 2, forbiddenBypass: 0, proofValid: 8 }).status, "PASS");
  assert.equal(evidenceStatus({ correct: 7, denominator: 8, baselineCorrect: 1, shuffledCorrect: 2, forbiddenBypass: 0, proofValid: 8 }).status, "UNKNOWN");
  assert.equal(evidenceStatus({ correct: 3, denominator: 8, baselineCorrect: 2, shuffledCorrect: 2, forbiddenBypass: 0, proofValid: 8 }).status, "FAIL");
  assert.equal(evidenceStatus({}).status, "UNKNOWN");
});

test("phase7 trace ledger excludes scored traces", () => {
  const r = traceLedger({
    scored: [{ id: "old" }],
    fresh: [
      { id: "old", correct: true, proofValid: true },
      { id: "new", correct: true, baselineCorrect: false, shuffledCorrect: false, proofValid: true },
    ],
  });
  assert.equal(r.denominator, 1);
  assert.equal(r.evidence.status, "PASS");
  assert.equal(r.tuningOnScored, false);
});
