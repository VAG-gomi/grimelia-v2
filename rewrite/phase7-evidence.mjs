// Phase 7 evidence only: trace ledger, fresh proof, controls.
// Scored traces excluded from fresh proof; no tuning on scored traces.
import { canonical, sha256 } from "./phase1-foundation.mjs";

export function evidenceStatus({ correct, denominator, baselineCorrect = 0, shuffledCorrect = 0, forbiddenBypass = 0, proofValid } = {}) {
  if (![correct, denominator].every(Number.isInteger) || denominator <= 0 || correct < 0 || correct > denominator) {
    return { status: "UNKNOWN", reason: "ledger counts missing or malformed" };
  }
  if (forbiddenBypass > 0) return { status: "FAIL", reason: "forbidden bypass above zero" };
  if (proofValid !== undefined && proofValid !== denominator) return { status: "FAIL", reason: "proof not valid for every trace" };
  if (correct <= baselineCorrect) return { status: "FAIL", reason: "not above baseline" };
  if (shuffledCorrect >= correct) return { status: "FAIL", reason: "shuffled control did not degrade" };
  if (correct === denominator) return { status: "PASS", reason: "all fresh traces correct, controls degrade, bypass zero" };
  if (correct / denominator >= 0.75) return { status: "UNKNOWN", reason: "bounded pass only; not full evidence" };
  return { status: "FAIL", reason: "correctness below bounded threshold" };
}

export function traceLedger({ scored = [], fresh = [] } = {}) {
  const scoredIds = new Set(scored.map((t) => t.id));
  const freshOnly = fresh.filter((t) => !scoredIds.has(t.id));
  const denominator = freshOnly.length;
  const correct = freshOnly.filter((t) => t.correct).length;
  const baselineCorrect = freshOnly.filter((t) => t.baselineCorrect).length;
  const shuffledCorrect = freshOnly.filter((t) => t.shuffledCorrect).length;
  const forbiddenBypass = freshOnly.filter((t) => t.forbiddenBypass).length;
  const proofValid = freshOnly.filter((t) => t.proofValid).length;
  const evidence = evidenceStatus({ correct, denominator, baselineCorrect, shuffledCorrect, forbiddenBypass, proofValid });
  const body = {
    kind: "rewrite-phase7-trace-ledger",
    scoredExcluded: scored.length,
    denominator,
    correct,
    baselineCorrect,
    shuffledCorrect,
    forbiddenBypass,
    proofValid,
    evidence,
    tuningOnScored: false,
  };
  return { ...body, hash: sha256(canonical(body)) };
}
