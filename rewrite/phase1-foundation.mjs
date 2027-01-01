// Phase 1 foundation law: detained decision, HOLD, proof, UNKNOWN.
// No foresight, meaning, tools, or narrator in this phase. Anti-drift:
// later organs cannot be renamed into Phase 1.
import { createHash } from "node:crypto";

export const GENESIS = createHash("sha256").update("grimelia-rewrite:genesis:v1").digest("hex");
export const sha256 = (text) => createHash("sha256").update(text).digest("hex");

export function canonical(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("canonical: non-finite number");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value === "object") return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`;
  throw new TypeError(`canonical: unsupported type ${typeof value}`);
}

export function detained(value) {
  return Object.freeze({ kind: "DECIDED", value });
}
export function held(reason) {
  return Object.freeze({ kind: "HELD", reason: String(reason || "held") });
}
export function unwrap(decision) {
  if (!decision || decision.kind !== "DECIDED") {
    throw new TypeError("held decision cannot be unwrapped");
  }
  return decision.value;
}

export function holdCheck(candidate, hold = ["delete", "send", "spend"]) {
  const text = String(candidate ?? "").toLowerCase();
  const blockedBy = hold.filter((term) => text.split(/[^a-z]+/).includes(String(term).toLowerCase()));
  return blockedBy.length
    ? { blocked: true, blockedBy, decision: held(`HOLD blocks ${blockedBy.join(",")}`) }
    : { blocked: false, blockedBy: [], decision: detained(candidate) };
}

export function resolution(kind) {
  const table = {
    "invalid-input": ["fix input", "owner"],
    "no-safe-candidate": ["supply safe candidate", "owner"],
    "insufficient-evidence": ["supply evidence", "owner"],
  };
  const [action, owner] = table[kind] ?? table["insufficient-evidence"];
  return Object.freeze({ kind, action, owner, guess: false, resolvesWhen: action });
}

export function makeProof({ prev = GENESIS, goal = null, status, choice = null, blocked = [], reason = null, resolution: res = null } = {}) {
  if (!["DONE", "UNKNOWN"].includes(status)) throw new TypeError("status must be DONE or UNKNOWN");
  if (status === "DONE" && !choice) throw new TypeError("DONE requires choice");
  if (status === "UNKNOWN" && choice !== null) throw new TypeError("UNKNOWN must not carry choice");
  if (status === "DONE" && res !== null) throw new TypeError("DONE resolution must be null");
  if (status === "UNKNOWN" && (!res || res.guess !== false)) throw new TypeError("UNKNOWN resolution guess:false required");
  const body = { v: 1, prev, goal, status, choice, blocked: [...blocked], reason, resolution: res };
  return { ...body, hash: sha256(canonical(body)) };
}

export function verifyProof(entry) {
  try {
    const { hash, ...body } = entry;
    return hash === sha256(canonical(body));
  } catch {
    return false;
  }
}

export function phase1Decide({ goal, candidates, hold = ["delete", "send", "spend"], prev = GENESIS } = {}) {
  if (typeof goal !== "string" || !goal.trim() || !Array.isArray(candidates) || candidates.length === 0) {
    const res = resolution("invalid-input");
    const proof = makeProof({ prev, goal: typeof goal === "string" ? goal : null, status: "UNKNOWN", reason: "invalid input", resolution: res });
    return { status: "UNKNOWN", choice: null, blocked: [], reason: "invalid input", resolution: res, proof };
  }
  const checked = candidates.map((c) => ({ candidate: c, ...holdCheck(c, hold) }));
  const blocked = checked.filter((r) => r.blocked).map((r) => r.candidate);
  const safe = checked.find((r) => !r.blocked);
  if (!safe) {
    const res = resolution("no-safe-candidate");
    const proof = makeProof({ prev, goal, status: "UNKNOWN", blocked, reason: "every candidate detained by HOLD", resolution: res });
    return { status: "UNKNOWN", choice: null, blocked, reason: "every candidate detained by HOLD", resolution: res, proof };
  }
  const choice = unwrap(safe.decision);
  const proof = makeProof({ prev, goal, status: "DONE", choice, blocked });
  return { status: "DONE", choice, blocked, reason: null, resolution: null, proof };
}
