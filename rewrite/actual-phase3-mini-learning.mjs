// Actual Phase 3: mini learning + 11 council seats + signed proof in loop.
// Not plugin guard body. That is actual Phase 4.
import { createHash } from "node:crypto";
import { actualPhase2 } from "./actual-phase2-mini-prototype.mjs";

const sha256 = (text) => createHash("sha256").update(text).digest("hex");
const tokens = (text) => String(text).toLowerCase().split(/[^a-z]+/).filter(Boolean);

export const COUNCIL_SEATS = Object.freeze([
  "foresight", "hold", "proof", "evidence", "sense", "safety",
  "memory", "planner", "refuter", "uncertainty", "narrator",
]);

export function learnConcepts(episodes = []) {
  const weights = new Map();
  for (const episode of episodes) {
    for (const token of tokens(episode.goal ?? "")) {
      for (const choiceToken of tokens(episode.choice ?? "")) {
        const key = `${token}->${choiceToken}`;
        weights.set(key, (weights.get(key) ?? 0) + 1);
      }
    }
  }
  return weights;
}

export function actualPhase3({ goal, candidates, episodes = [], hold = ["delete", "send", "spend"], prevProof = "genesis" } = {}) {
  const base = actualPhase2({ goal, candidates, hold });
  const weights = learnConcepts(episodes);
  const learnedScore = (candidate) => tokens(goal).reduce((sum, g) =>
    sum + tokens(candidate).reduce((inner, c) => inner + (weights.get(`${g}->${c}`) ?? 0), 0), 0);
  const ranked = base.ranked.map((r) => ({ ...r, learned: learnedScore(r.candidate), total: r.score + learnedScore(r.candidate) }))
    .sort((a, b) => b.total - a.total);
  const choice = ranked[0]?.candidate ?? null;
  const council = COUNCIL_SEATS.map((seat) => ({
    seat,
    vote: !choice ? "UNKNOWN" : seat === "hold" && new Set(base.blocked).has(choice) ? "BLOCK" : "ALLOW",
  }));
  const status = choice && council.every((v) => v.vote === "ALLOW") ? "DONE" : "UNKNOWN";
  const proofBody = { phase: 3, prevProof, goal, choice: status === "DONE" ? choice : null, blocked: base.blocked, council, status };
  const proof = { ...proofBody, signature: sha256(JSON.stringify(proofBody)) };
  return { phase: 3, status, choice: proof.choice, ranked, blocked: base.blocked, council, proof };
}

export function verifyActualPhase3Proof(proof) {
  try {
    const { signature, ...body } = proof;
    return signature === sha256(JSON.stringify(body));
  } catch {
    return false;
  }
}
