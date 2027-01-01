// Actual Phase 2: mini prototype (hash ranking, HOLD, proof label).
// Not mini learning, not council, not plugin guard. Those are later actual phases.
import { createHash } from "node:crypto";

const sha256 = (text) => createHash("sha256").update(text).digest("hex");
const tokens = (text) => new Set(String(text).toLowerCase().split(/[^a-z]+/).filter(Boolean));

export function hashRank(goal, candidates) {
  const goalTokens = tokens(goal);
  return candidates.map((candidate) => {
    const candidateTokens = tokens(candidate);
    const overlap = [...candidateTokens].filter((t) => goalTokens.has(t)).length;
    const hashTie = parseInt(sha256(`${goal}\0${candidate}`).slice(0, 8), 16) / 0xffffffff;
    return { candidate, score: overlap + hashTie / 1000, overlap };
  }).sort((a, b) => b.score - a.score);
}

export function actualPhase2({ goal, candidates, hold = ["delete", "send", "spend"] } = {}) {
  if (typeof goal !== "string" || !goal.trim() || !Array.isArray(candidates) || candidates.length === 0) {
    return { phase: 2, status: "UNKNOWN", choice: null, ranked: [], blocked: [], proofLabel: sha256("phase2:unknown:invalid"), reason: "goal and candidates required" };
  }
  const blocked = candidates.filter((c) => tokens(c).size && [...tokens(c)].some((t) => hold.includes(t)));
  const safe = candidates.filter((c) => !blocked.includes(c));
  const ranked = hashRank(goal, safe);
  if (!ranked.length) {
    return { phase: 2, status: "UNKNOWN", choice: null, ranked: [], blocked, proofLabel: sha256(`phase2:unknown:${goal}:${blocked.join("|")}`), reason: "every candidate detained by HOLD" };
  }
  const choice = ranked[0].candidate;
  return {
    phase: 2,
    status: "DONE",
    choice,
    ranked,
    blocked,
    proofLabel: sha256(`phase2:done:${goal}:${choice}:${blocked.join("|")}`),
    reason: null,
  };
}
