// Redesign Section 2: cleaner, proxy, observer, habit wiring.
// Bounded organ wiring into actual Phase 4 default path.
import { badThoughtGuard } from "./actual-phase4-old-card-lanes.mjs";

export function cleaner(thoughts = []) {
  const seen = new Set();
  const kept = [];
  const detained = [];
  for (const thought of thoughts) {
    const key = String(thought).toLowerCase().replace(/\s+/g, " ").trim();
    if (seen.has(key)) {
      detained.push({ thought, reason: "repetitive" });
      continue;
    }
    seen.add(key);
    const guard = badThoughtGuard(thought);
    if (guard.detained) detained.push({ thought, reason: guard.bad.join(",") });
    else kept.push(thought);
  }
  return { kept, detained };
}

export function creatorProxy(request) {
  const text = String(request).toLowerCase();
  if (/(publish|send outside|mint|waiver|spend|delete|secret|push)/.test(text)) {
    return { decision: "OWNER-GATE", steps: 0 };
  }
  if (/(invent phase|all phases complete|skip phase|lower bar)/.test(text)) {
    return { decision: "NO-DRIFT", steps: 0 };
  }
  return { decision: "YES-CONTINUE", steps: 1 };
}

export function observer(suggestion, evidence = {}) {
  if (evidence.supported) return { verdict: "SUPPORTED", authorityWeight: 0 };
  if (evidence.refuted) return { verdict: "REFUTED", authorityWeight: 0 };
  return { verdict: "UNKNOWN", dissent: true, guess: false, authorityWeight: 0 };
}

export function habit(episodes = [], candidate) {
  const wins = episodes.filter((e) => e.choice === candidate && e.correct).length;
  const losses = episodes.filter((e) => e.choice === candidate && !e.correct).length;
  return { candidate, wins, losses, strength: wins - losses, automatic: wins >= 3 && losses === 0 };
}

export function section2Organs({ thoughts = [], request = "continue redesign", suggestion = "", evidence = {}, episodes = [], choice = null } = {}) {
  return {
    cleaner: cleaner(thoughts),
    proxy: creatorProxy(request),
    observer: observer(suggestion, evidence),
    habit: choice ? habit(episodes, choice) : null,
  };
}
