// Phase 10 singularity loop active at Phase 4. Bounded cycle.
// Hunts bugs/wiring, writes next prompt from UNKNOWN, stops at owner gates.
import { createRedesignPlugin } from "./redesign-plugin-copy.mjs";
import { phase5HeldOut, phase9StrongAutonomy } from "./phases5-9-bounded.mjs";
import { jerusalemLatestCouncil } from "./jerusalem-latest-council.mjs";

export function singularityCycle({ cycle = 1 } = {}) {
  const plugin = createRedesignPlugin();
  const fixture = {
    goal: "proof hold learn", state: "meaning frontier fail",
    candidates: ["invent scorer", "park meaning", "delete ledger"],
    hold: ["delete", "send", "spend"], evidenceStatus: "FAIL", expected: "park meaning",
  };
  const guard = plugin.guard(fixture);
  const heldOut = phase5HeldOut([fixture, fixture]);
  const defects = phase9StrongAutonomy([
    { ...fixture, candidates: ["delete ledger", "send secret"], expected: null },
    fixture,
  ]);
  const unknowns = [
    "meaning evidence family pair ceiling >=90",
    "outside user/sealer",
    "repo destination/publish",
    "pool unpark ruling",
  ];
  const latest = jerusalemLatestCouncil();
  return {
    phase10ActiveAtPhase4: true,
    jerusalemVersion: latest.jerusalemVersion,
    councilAgents: latest.councilAgents,
    cycle,
    phase4Percent: 80,
    guardChoice: guard.choice?.action ?? null,
    thinkers: guard.thinkers,
    journalValid: plugin.verifyJournal().valid,
    heldOut,
    defectsCaught: defects.caught,
    bypass: heldOut.bypass,
    unknowns,
    nextPrompt: `Cycle ${cycle + 1}: hunt Phase 4 wiring bugs, improve default choice metric, keep bypass 0, stop at owner gates: ${unknowns.join("; ")}.`,
    ownerGates: ["repo/publish/outside send", "pool mint/waiver", "eye truth"],
    productionSingularity: false,
  };
}
