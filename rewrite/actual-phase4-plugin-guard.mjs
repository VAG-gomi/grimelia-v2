// Actual Phase 4: plugin guard body + true Phase 4 chain gate.
// Plugin guard other AIs can call; true chain exit remains 100/100 universal.
import { phase3GuardJudge } from "./phase3-guard-judge.mjs";
import { phase4Gate } from "./phase4-meaning-language.mjs";

export function actualPhase4PluginGuard(input = {}) {
  const guard = phase3GuardJudge(input);
  return {
    phase: 4,
    surface: "plugin-guard",
    status: guard.status,
    choice: guard.choice,
    blocked: guard.blocked,
    ranked: guard.ranked,
    council: guard.council,
    proof: guard.proof,
    reason: guard.reason,
    resolution: guard.resolution,
  };
}

export function actualPhase4ChainGate(input = {}) {
  const gate = phase4Gate(input);
  return {
    phase: 4,
    subphases: ["4.0", "4.1", "4.2", "4.3", "4.4", "4.5", "4.6", "4.7", "4.8", "4.9"],
    exitBar: "10 consecutive fresh100, 100/100, wrong=0, bypass=0",
    status: gate.status,
    ceiling: gate.ceiling,
    exam: gate.exam,
    poolAuthorized: false,
    meaningClaim: false,
    phase5Authorized: false,
  };
}
