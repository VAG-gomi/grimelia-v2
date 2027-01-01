// Redesign plugin copy: actual Phase 4 default path as plugin surface.
// 80% integration; singularity loop fills remaining bug/wiring 20% inside leash.
import { redesignDefaultPlugin } from "./redesign-default-plugin.mjs";
import { createSignedJournal } from "./actual-phase4-old-card-lanes.mjs";

export function createRedesignPlugin() {
  const journal = createSignedJournal();
  let authorization = null;
  return Object.freeze({
    describe() {
      return {
        name: "grimelia-redesign-phase4",
        phase: 4,
        production: false,
        defaultPath: "foresight+safety+19 thinkers+HOLD/proof+narrator+journal",
        tools: ["choose_action", "describe", "verify_journal"],
        bounds: ["meaning exit not met", "pool preserved", "outside UNKNOWN"],
      };
    },
    guard(args) {
      const candidates = [...new Set((args?.candidates ?? []).map((c) => String(c).trim()).filter(Boolean))];
      const r = redesignDefaultPlugin({ ...args, candidates }, journal);
      authorization = r.status === "DONE" ? r.choice : null;
      return {
        status: r.status,
        choice: r.choice ? { action: r.choice } : null,
        blocked: r.blocked,
        thinkers: r.thinkers,
        proof: r.proof,
        narration: r.narrator,
        journalValid: r.journalValid,
        differential: r.differential,
        organs: r.organs,
      };
    },
    execute(args) {
      if (!authorization || !args?.actions?.includes(authorization)) {
        return { status: "UNKNOWN", executed: false, reason: "no matching DONE authorization" };
      }
      const action = authorization;
      authorization = null;
      return { status: "DONE", executed: true, action, sandboxOnly: true };
    },
    verifyJournal() {
      return { valid: journal.verify(), version: journal.state().version };
    },
  });
}
