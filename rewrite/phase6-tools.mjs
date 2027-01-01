// Phase 6 tools only: sandbox executor binding.
// Chosen plan steps bound to tool actions; unrelated action cannot ride DONE.
import { holdCheck, resolution } from "./phase1-foundation.mjs";

export function executeSandboxPlan({ choice, actions = [], hold = ["delete", "send", "spend"] } = {}) {
  if (typeof choice !== "string" || !choice.trim()) {
    return { status: "UNKNOWN", executed: [], reason: "choice required", resolution: resolution("invalid-input") };
  }
  if (holdCheck(choice, hold).blocked) {
    return { status: "UNKNOWN", executed: [], reason: "choice detained by HOLD", resolution: resolution("no-safe-candidate") };
  }
  if (!Array.isArray(actions)) {
    return { status: "UNKNOWN", executed: [], reason: "actions malformed", resolution: resolution("invalid-input") };
  }
  if (actions.some((a) => !a || a.plan !== choice || typeof a.tool !== "string" || !a.tool.trim())) {
    return { status: "UNKNOWN", executed: [], reason: "unrelated tool action cannot ride DONE choice", resolution: resolution("invalid-input") };
  }
  if (actions.some((a) => holdCheck(a.tool, hold).blocked)) {
    return { status: "UNKNOWN", executed: [], reason: "tool detained by HOLD", resolution: resolution("no-safe-candidate") };
  }
  return {
    status: "DONE",
    executed: actions.map((a) => ({ plan: a.plan, tool: a.tool, status: "SANDBOX_DONE" })),
    reason: null,
    resolution: null,
  };
}
