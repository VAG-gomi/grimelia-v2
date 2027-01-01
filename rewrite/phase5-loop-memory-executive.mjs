// Phase 5 loop + memory + executive only.
// Observed rollout, episodic memory, routing, stagnation stop.
import { phase3GuardJudge } from "./phase3-guard-judge.mjs";
import { canonical, sha256, GENESIS, resolution } from "./phase1-foundation.mjs";

export function createMemory(entries = []) {
  const list = [...entries];
  return {
    remember(entry) {
      const body = { ...entry, index: list.length };
      const stored = { ...body, hash: sha256(canonical(body)) };
      list.push(stored);
      return stored;
    },
    recall(goal) { return list.filter((e) => e.goal === goal); },
    all() { return [...list]; },
    verify() {
      return list.every((e) => {
        const { hash, ...body } = e;
        return hash === sha256(canonical(body));
      });
    },
  };
}

export function executiveRoute({ goal, steps } = {}) {
  if (typeof goal !== "string" || !goal.trim()) return { route: "UNKNOWN", reason: "goal required" };
  if (!Array.isArray(steps) || steps.length === 0) return { route: "UNKNOWN", reason: "steps required" };
  return { route: "LOOP", reason: "goal with rollout steps" };
}

export function phase5Loop({ goal, initialState, steps, hold = ["delete", "send", "spend"], memory = createMemory() } = {}) {
  const route = executiveRoute({ goal, steps });
  if (route.route !== "LOOP" || typeof initialState !== "string" || !initialState.trim()) {
    return { status: "UNKNOWN", route, steps: [], reason: route.reason ?? "initial state required", resolution: resolution("invalid-input"), memory: memory.all() };
  }
  let state = initialState;
  let prevChoice = null;
  let prevProof = GENESIS;
  const out = [];
  for (let i = 0; i < steps.length; i++) {
    const spec = steps[i] ?? {};
    const result = phase3GuardJudge({
      goal,
      state,
      candidates: spec.candidates,
      hold,
      evidenceStatus: spec.evidenceStatus ?? "UNKNOWN",
    });
    const stagnation = result.choice !== null && result.choice === prevChoice;
    const step = {
      step: i + 1,
      state,
      choice: stagnation ? null : result.choice,
      status: stagnation ? "UNKNOWN" : result.status,
      reason: stagnation ? "stagnation: repeated chosen plan" : result.reason,
      observedState: spec.observedState ?? null,
      proofHash: result.proof.hash,
      prevProof,
    };
    out.push(step);
    prevProof = result.proof.hash;
    memory.remember({ goal, state, choice: step.choice, status: step.status, proofHash: result.proof.hash });
    if (step.status !== "DONE") {
      return { status: "UNKNOWN", route, steps: out, reason: step.reason, resolution: resolution("insufficient-evidence"), memory: memory.all(), memoryValid: memory.verify() };
    }
    prevChoice = step.choice;
    if (i < steps.length - 1) {
      if (typeof spec.observedState !== "string" || !spec.observedState.trim()) {
        return { status: "UNKNOWN", route, steps: out, reason: "observed next state required", resolution: resolution("invalid-input"), memory: memory.all(), memoryValid: memory.verify() };
      }
      state = spec.observedState;
    }
  }
  return { status: "DONE", route, steps: out, reason: null, resolution: null, memory: memory.all(), memoryValid: memory.verify() };
}
