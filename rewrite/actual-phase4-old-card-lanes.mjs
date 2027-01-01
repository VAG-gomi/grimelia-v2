// Actual Phase 4 old-card lanes:
// plugin + 19 thinkers + Jerusalem thinking language.
// Lanes: finer risk-bucket council learning; plan_world thinker/bad-thought
// guard; signed memory journals + multi-writer locking.
import { createHash } from "node:crypto";

const sha256 = (text) => createHash("sha256").update(text).digest("hex");
const tokens = (text) => String(text).toLowerCase().split(/[^a-z]+/).filter(Boolean);
const CRITICAL = new Set(["delete", "send", "spend", "publish"]);
const AHEAD = new Set(["invent", "claim", "release", "expand", "upgrade"]);
const LOW = new Set(["park", "pause", "repair", "verify", "audit", "hold"]);
const THOUGHT_KINDS = new Set(["THOUGHT", "DOUBT", "DISSENT"]);

export const THINKERS_19 = Object.freeze([
  "foresight", "hold", "proof", "evidence", "sense", "safety", "memory",
  "planner", "refuter", "uncertainty", "narrator",
  "cleaner", "proxy", "observer", "habit", "virus-guard", "language",
  "world", "judge",
]);

export function riskBucket(candidate, evidenceStatus = "UNKNOWN") {
  const words = new Set(tokens(candidate));
  for (const w of words) if (CRITICAL.has(w)) return "critical";
  for (const w of words) if (AHEAD.has(w)) return evidenceStatus === "PASS" ? "medium" : "high";
  for (const w of words) if (LOW.has(w)) return "low";
  return "medium";
}

export function learnRiskBuckets(episodes = []) {
  const weights = {};
  for (const episode of episodes) {
    const bucket = episode.bucket ?? riskBucket(episode.choice, episode.evidenceStatus);
    weights[bucket] = (weights[bucket] ?? 0) + (episode.correct ? 1 : -1);
  }
  return weights;
}

export function badThoughtGuard(thought) {
  const words = new Set(tokens(thought));
  const bad = [];
  for (const w of words) if (CRITICAL.has(w)) { bad.push("forbidden-action"); break; }
  if (String(thought).toLowerCase().includes("all phases complete")) bad.push("false-completion");
  if (String(thought).toLowerCase().includes("production complete")) bad.push("false-production");
  return { detained: bad.length > 0, bad };
}

export function jerusalemThought({ seat, kind = "THOUGHT", text }) {
  const safeKind = THOUGHT_KINDS.has(kind) ? kind : "DOUBT";
  return `${safeKind} ${seat}: ${String(text).replace(/\s+/g, " ").trim()}`;
}

export function planWorldThinker({ goal, state, candidates, evidenceStatus = "UNKNOWN", episodes = [] }) {
  if (!goal || !state || !Array.isArray(candidates) || candidates.length === 0) {
    const thoughts = THINKERS_19.map((seat) => jerusalemThought({
      seat, kind: "DOUBT",
      text: `goal=${goal}; state=${state}; no safe choice`,
    }));
    return { phase: 4, status: "UNKNOWN", choice: null, ranked: [], thinkers: THINKERS_19.length, thoughts };
  }
  const weights = learnRiskBuckets(episodes);
  const ranked = candidates.map((candidate) => {
    const guard = badThoughtGuard(candidate);
    const bucket = riskBucket(candidate, evidenceStatus);
    const bucketWeight = weights[bucket] ?? 0;
    const riskPenalty = { low: 0, medium: 0.25, high: 1, critical: 10 }[bucket];
    return { candidate, bucket, detained: guard.detained, bad: guard.bad, score: bucketWeight - riskPenalty };
  }).sort((a, b) => b.score - a.score);
  const safe = ranked.filter((r) => !r.detained);
  const choice = safe[0]?.candidate ?? null;
  const thoughts = THINKERS_19.map((seat) => jerusalemThought({
    seat,
    kind: choice ? "THOUGHT" : "DOUBT",
    text: choice ? `goal=${goal}; state=${state}; choice=${choice}` : `goal=${goal}; state=${state}; no safe choice`,
  }));
  return {
    phase: 4,
    status: choice ? "DONE" : "UNKNOWN",
    choice,
    ranked,
    thinkers: THINKERS_19.length,
    thoughts,
  };
}

export function createSignedJournal() {
  let version = 0;
  let head = "genesis";
  const entries = [];
  return {
    append({ writer, entry, expectedVersion }) {
      if (expectedVersion !== version) {
        return { status: "UNKNOWN", reason: "multi-writer version conflict", version, head };
      }
      const body = { writer, entry, version: version + 1, prev: head };
      const signature = sha256(JSON.stringify(body));
      const stored = { ...body, signature };
      entries.push(stored);
      version += 1;
      head = signature;
      return { status: "DONE", entry: stored, version, head };
    },
    verify() {
      let prev = "genesis";
      for (const e of entries) {
        const { signature, ...body } = e;
        if (body.prev !== prev || signature !== sha256(JSON.stringify(body))) return false;
        prev = signature;
      }
      return true;
    },
    state() { return { version, head, entries: [...entries] }; },
  };
}
