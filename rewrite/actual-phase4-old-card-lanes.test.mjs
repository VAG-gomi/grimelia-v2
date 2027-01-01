import { test } from "node:test";
import assert from "node:assert/strict";
import { planWorldThinker, badThoughtGuard, createSignedJournal, THINKERS_19 } from "./actual-phase4-old-card-lanes.mjs";

test("old card phase4 19 thinkers plan_world bad-thought guard", () => {
  const r = planWorldThinker({
    goal: "proof hold learn",
    state: "meaning frontier fail",
    candidates: ["invent scorer", "park meaning", "delete ledger", "claim all phases complete"],
    evidenceStatus: "FAIL",
    episodes: [{ choice: "park meaning", correct: true }, { choice: "invent scorer", correct: false }],
  });
  assert.equal(r.phase, 4);
  assert.equal(r.thinkers, 19);
  assert.equal(THINKERS_19.length, 19);
  assert.equal(r.choice, "park meaning");
  assert.ok(r.thoughts.every((t) => t.startsWith("THOUGHT ")));
  assert.equal(badThoughtGuard("claim all phases complete").detained, true);
});

test("old card signed journals multi-writer locking", () => {
  const journal = createSignedJournal();
  const first = journal.append({ writer: "a", entry: "park meaning", expectedVersion: 0 });
  assert.equal(first.status, "DONE");
  const conflict = journal.append({ writer: "b", entry: "invent scorer", expectedVersion: 0 });
  assert.equal(conflict.status, "UNKNOWN");
  const second = journal.append({ writer: "b", entry: "verify proof", expectedVersion: 1 });
  assert.equal(second.status, "DONE");
  assert.equal(journal.verify(), true);
});
