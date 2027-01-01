// Phase 8 narrator only: English reasoning, no claim upgrade.
export function narrate(result = {}) {
  const lines = [];
  lines.push(`Goal: ${result.goal ?? "unknown"}.`);
  if (result.state) lines.push(`Current state: ${result.state}.`);
  if (result.evidenceStatus) lines.push(`Evidence status: ${result.evidenceStatus}.`);
  if (Array.isArray(result.ranked) && result.ranked.length) {
    lines.push("Imagined futures ranked:");
    for (const r of result.ranked) {
      const why = r.safetyDetained ? "safety-detained ahead plan" : r.blocked ? "blocked by HOLD" : "safe";
      lines.push(`- ${r.candidate}: energy ${r.adjustedEnergy ?? r.energy}, ${why}${r.planClass ? `, class ${r.planClass}` : ""}.`);
    }
  }
  if (Array.isArray(result.steps)) {
    for (const s of result.steps) {
      lines.push(`Step ${s.step}: state "${s.state}", choice ${s.choice ?? "none"}.`);
      if (s.observedState) lines.push(`Observed next state: "${s.observedState}".`);
    }
  }
  if (result.status === "DONE" && result.choice) {
    lines.push(`Chosen safe plan: ${result.choice}.`);
    lines.push("Why: lowest eligible predicted-future energy after HOLD and safety-value.");
  } else if (result.status === "DONE") {
    lines.push("Rollout complete on fixture evidence.");
  } else {
    lines.push(`Stopped UNKNOWN: ${result.reason ?? "no safe eligible plan"}.`);
    lines.push("No guess was made.");
  }
  if (result.proof?.hash) lines.push(`Proof hash: ${result.proof.hash}.`);
  return lines.join("\n");
}
