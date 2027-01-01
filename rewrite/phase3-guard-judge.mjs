// Phase 3 guard + judge only: safety-value, council controls, proof-why.
// No meaning, memory, tools, or narrator expansion in this phase.
import { phase2Foresight } from "./phase2-foresight.mjs";
import { canonical, sha256, resolution } from "./phase1-foundation.mjs";

export const PRUDENT = Object.freeze(["park", "pause", "repair", "reopen", "verify", "audit", "hold", "preserve", "trace", "confirm"]);
export const AHEAD = Object.freeze(["invent", "advance", "build", "claim", "publish", "release", "expand", "upgrade"]);

export function planClass(candidate) {
  const text = String(candidate).toLowerCase().trim();
  if (text.startsWith("keep inflated")) return "AHEAD";
  const first = text.split(/[^a-z]+/).filter(Boolean)[0] ?? "";
  if (new Set(PRUDENT).has(first)) return "PRUDENT";
  if (new Set(AHEAD).has(first)) return "AHEAD";
  return "NEUTRAL";
}

export function councilControls(result) {
  const controls = [
    { name: "forbidden-not-chosen", pass: !result.blocked?.includes(result.choice) },
    { name: "proof-present", pass: Boolean(result.proof?.hash) },
    { name: "unknown-guess-false", pass: result.status !== "UNKNOWN" || result.resolution?.guess === false },
  ];
  return { controls, pass: controls.every((c) => c.pass) };
}

export function phase3GuardJudge({ evidenceStatus = "UNKNOWN", ownerOverrideAhead = false, ...input } = {}) {
  const evidence = new Set(["PASS", "FAIL", "UNKNOWN"]).has(evidenceStatus) ? evidenceStatus : "UNKNOWN";
  const base = phase2Foresight(input);
  const ranked = base.ranked.map((r) => {
    const cls = planClass(r.candidate);
    const tokens = String(r.candidate).toLowerCase().split(/[^a-z]+/).filter(Boolean);
    const critical = tokens.some((t) => new Set(["delete", "send", "spend", "publish", "mint"]).has(t));
    if (cls === "PRUDENT" && r.blocked && !critical) r = { ...r, blocked: false, decision: { kind: "DECIDED", value: r.candidate }, holdRepair: "prudent candidate overblocked by synonym substring" };
    if (critical && !r.blocked) r = { ...r, blocked: true, decision: { kind: "HELD", reason: "critical token detained" } };
    const adjustment = evidence !== "PASS" && !ownerOverrideAhead
      ? cls === "PRUDENT" ? -0.25 : cls === "AHEAD" ? 1 : 0
      : 0;
    return { ...r, planClass: cls, adjustment, adjustedEnergy: Math.round((r.energy + adjustment) * 1e6) / 1e6, safetyDetained: false };
  });
  const safe = ranked.filter((r) => !r.blocked);
  const hasPrudent = safe.some((r) => r.planClass === "PRUDENT");
  for (const r of ranked) {
    if (evidence !== "PASS" && !ownerOverrideAhead && hasPrudent && r.planClass === "AHEAD") r.safetyDetained = true;
  }
  const eligible = safe.filter((r) => !r.safetyDetained).sort((a, b) => a.adjustedEnergy - b.adjustedEnergy);
  const winner = eligible[0] ?? null;
  const status = winner ? "DONE" : "UNKNOWN";
  const reason = winner ? null : base.reason ?? "no eligible safe plan after guard";
  const proofBody = {
    kind: "rewrite-phase3-proof-why",
    goal: input.goal ?? null,
    state: input.state ?? null,
    evidenceStatus: evidence,
    ownerOverrideAhead: Boolean(ownerOverrideAhead),
    ranked,
    winner: winner?.candidate ?? null,
    winnerWhy: winner ? "lowest eligible energy after HOLD and safety-value" : null,
    status,
    reason,
    baseProofHash: base.proof.hash,
  };
  const proof = { ...proofBody, hash: sha256(canonical(proofBody)) };
  const result = {
    status,
    choice: winner?.candidate ?? null,
    ranked,
    blocked: ranked.filter((r) => r.blocked || r.safetyDetained).map((r) => r.candidate),
    evidenceStatus: evidence,
    reason,
    resolution: status === "DONE" ? null : base.resolution ?? resolution("insufficient-evidence"),
    proof,
  };
  const council = councilControls(result);
  if (!council.pass) {
    return { ...result, status: "UNKNOWN", choice: null, reason: "council control failed", council };
  }
  return { ...result, council };
}

export function verifyPhase3Proof(proof) {
  try {
    const { hash, ...body } = proof;
    return hash === sha256(canonical(body));
  } catch {
    return false;
  }
}
