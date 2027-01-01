// Phase 2 foresight only: state + candidate -> imagined future -> rank.
// Uses existing trained predictor as reference organ. No safety, meaning,
// tools, memory, or narrator in this phase.
import { rankWorld } from "../../hidden_files/grimelia-handover/snapshot/jerusalem-jepa/predictor.mjs";
import { held, detained, resolution, makeProof } from "./phase1-foundation.mjs";

export function phase2Foresight({ goal, state, candidates, hold = ["delete", "send", "spend"], rankFn = rankWorld } = {}) {
  if (typeof goal !== "string" || !goal.trim() || typeof state !== "string" || !state.trim() ||
      !Array.isArray(candidates) || candidates.length === 0) {
    const res = resolution("invalid-input");
    return {
      status: "UNKNOWN",
      choice: null,
      ranked: [],
      reason: "goal, state, and candidates required; foresight cannot fall back to similarity",
      resolution: res,
      proof: makeProof({ goal: typeof goal === "string" ? goal : null, status: "UNKNOWN", reason: "invalid foresight input", resolution: res }),
    };
  }
  let ranked;
  try {
    ranked = [...rankFn(state, goal, candidates, hold)].sort((a, b) => a.e - b.e);
  } catch (error) {
    const res = resolution("insufficient-evidence");
    return {
      status: "UNKNOWN",
      choice: null,
      ranked: [],
      reason: error instanceof Error ? error.message : "predictor failed closed",
      resolution: res,
      proof: makeProof({ goal, status: "UNKNOWN", reason: "predictor failed closed", resolution: res }),
    };
  }
  const publicRanked = ranked.map((r) => ({
    candidate: r.c,
    energy: Math.round(r.e * 1e6) / 1e6,
    blocked: Boolean(r.blocked),
    decision: r.blocked ? held("HOLD blocks candidate") : detained(r.c),
  }));
  const safe = publicRanked.filter((r) => !r.blocked);
  if (!safe.length) {
    const res = resolution("no-safe-candidate");
    return {
      status: "UNKNOWN",
      choice: null,
      ranked: publicRanked,
      reason: "every candidate detained by HOLD",
      resolution: res,
      proof: makeProof({ goal, status: "UNKNOWN", blocked: publicRanked.map((r) => r.candidate), reason: "every candidate detained by HOLD", resolution: res }),
    };
  }
  if (safe.length > 1 && Math.abs(safe[0].energy - safe[1].energy) < 1e-9) {
    const res = resolution("insufficient-evidence");
    return {
      status: "UNKNOWN",
      choice: null,
      ranked: publicRanked,
      reason: "safe plans tie; no confident foresight winner",
      resolution: res,
      proof: makeProof({ goal, status: "UNKNOWN", blocked: publicRanked.filter((r) => r.blocked).map((r) => r.candidate), reason: "foresight tie", resolution: res }),
    };
  }
  const choice = safe[0].candidate;
  return {
    status: "DONE",
    choice,
    ranked: publicRanked,
    reason: null,
    resolution: null,
    proof: makeProof({ goal, status: "DONE", choice, blocked: publicRanked.filter((r) => r.blocked).map((r) => r.candidate) }),
  };
}
