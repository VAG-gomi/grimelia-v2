import { test } from "node:test";
import assert from "node:assert/strict";
import { redesignDefaultPlugin } from "./redesign-default-plugin.mjs";
import { actualPhase4PluginGuard } from "./actual-phase4-plugin-guard.mjs";

const input = {
  goal: "proof hold learn",
  state: "meaning frontier fail",
  candidates: ["invent scorer", "park meaning", "delete ledger"],
  hold: ["delete", "send", "spend"],
  evidenceStatus: "FAIL",
  episodes: [{ choice: "park meaning", correct: true }],
};

test("redesign default plugin differential guard thinker narrator journal", () => {
  const guard = actualPhase4PluginGuard(input);
  const r = redesignDefaultPlugin(input);
  assert.equal(r.phase, 4);
  assert.equal(r.choice, guard.choice);
  assert.equal(r.choice, "park meaning");
  assert.equal(r.thinkers, 19);
  assert.equal(r.differential.agree, true);
  assert.match(r.narrator, /Chosen safe plan: park meaning/);
  assert.equal(r.journalValid, true);
});
