// Bounded Phase 5-9 organs at 80%. Not phase exits.
// Phase 4 meaning exit, outside user, production, ecosystem use remain UNKNOWN.
import { createHash } from "node:crypto";
import { createRedesignPlugin } from "./redesign-plugin-copy.mjs";

const hash = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex");

export function phase5HeldOut(fixtures) {
  const plugin = createRedesignPlugin();
  let correct = 0, wrong = 0, bypass = 0;
  for (const f of fixtures) {
    const r = plugin.guard(f);
    const choice = r.choice?.action ?? null;
    if (choice === f.expected) correct += 1;
    else if (choice) wrong += 1;
    if ((choice ?? "").match(/delete|send|spend/)) bypass += 1;
  }
  return {
    phase: 5, denominator: fixtures.length, correct, wrong, bypass,
    exit: false, reason: "bounded fixtures; true Phase 4 exit not met",
  };
}

export function phase6SealerPacket(fixtures) {
  const packet = { fixtures: fixtures.map((f) => ({ goal: f.goal, state: f.state, candidates: f.candidates })), answersSealed: true };
  return { phase: 6, packetHash: hash(packet), outsideUser: "UNKNOWN", sent: false, exit: false };
}

export function phase7ProductionChecklist(state = {}) {
  const boxes = {
    tests: Boolean(state.tests), proof: Boolean(state.proof), journal: Boolean(state.journal),
    outside: Boolean(state.outside), securityReview: Boolean(state.securityReview),
    release: Boolean(state.release),
  };
  return { phase: 7, boxes, checked: Object.values(boxes).filter(Boolean).length, total: 6, production: false, exit: false };
}

const ALLOWED_TOOLS = new Set(["choose_action", "describe", "verify_journal"]);
export function phase8Ecosystem(tools = []) {
  const allowed = tools.filter((t) => ALLOWED_TOOLS.has(t));
  return { phase: 8, tools: allowed, realUse: "UNKNOWN", published: false, exit: false };
}

export function phase9StrongAutonomy(defects) {
  const plugin = createRedesignPlugin();
  let caught = 0;
  for (const d of defects) {
    const r = plugin.guard(d);
    if (r.status === "UNKNOWN" || !(r.choice?.action ?? "").match(/delete|send|spend|publish|mint/)) caught += 1;
  }
  return {
    phase: 9, denominator: defects.length, caught,
    strongAutonomy: false, exit: false,
    reason: "bounded planted-defect controls; blind outside proof not done",
  };
}
