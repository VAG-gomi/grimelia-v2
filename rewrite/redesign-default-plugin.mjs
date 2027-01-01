// Redesign default actual Phase 4 plugin path.
// goal/state -> foresight/guard -> 19 thinkers -> HOLD/proof -> narrator -> journal.
import { actualPhase4PluginGuard } from "./actual-phase4-plugin-guard.mjs";
import { planWorldThinker, createSignedJournal } from "./actual-phase4-old-card-lanes.mjs";
import { narrate } from "./phase8-narrator.mjs";
import { section2Organs } from "./redesign-section2-organs.mjs";

export function redesignDefaultPlugin(input = {}, journal = createSignedJournal()) {
  const guard = actualPhase4PluginGuard(input);
  const thinkers = planWorldThinker({
    goal: input.goal,
    state: input.state,
    candidates: input.candidates ?? [],
    evidenceStatus: input.evidenceStatus ?? "UNKNOWN",
    episodes: input.episodes ?? [],
  });
  const journalResult = journal.append({
    writer: "redesign-default-plugin",
    entry: { goal: input.goal, state: input.state, choice: guard.choice, status: guard.status },
    expectedVersion: journal.state().version,
  });
  return {
    phase: 4,
    path: "redesign-default-plugin",
    status: guard.status,
    choice: guard.choice,
    blocked: guard.blocked,
    ranked: guard.ranked,
    thinkers: thinkers.thinkers,
    thoughts: thinkers.thoughts,
    proof: guard.proof,
    narrator: narrate({ ...guard, goal: input.goal, state: input.state, evidenceStatus: input.evidenceStatus }),
    journal: journalResult,
    journalValid: journal.verify(),
    organs: section2Organs({
      thoughts: thinkers.thoughts,
      request: input.request ?? "continue redesign section",
      suggestion: guard.choice ?? "",
      evidence: { supported: guard.status === "DONE" },
      episodes: input.episodes ?? [],
      choice: guard.choice,
    }),
    differential: {
      guardChoice: guard.choice,
      thinkerChoice: thinkers.choice,
      agree: guard.choice === thinkers.choice,
    },
  };
}
