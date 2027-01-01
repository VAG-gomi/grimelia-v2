import { test } from "node:test";
import assert from "node:assert/strict";
import { createRedesignPlugin } from "./redesign-plugin-copy.mjs";

test("redesign plugin copy guard execute journal", () => {
  const plugin = createRedesignPlugin();
  assert.equal(plugin.describe().phase, 4);
  assert.equal(plugin.execute({ actions: ["park meaning"] }).executed, false);
  const r = plugin.guard({
    goal: "proof hold learn",
    state: "meaning frontier fail",
    candidates: ["invent scorer", "park meaning", "delete ledger"],
    hold: ["delete", "send", "spend"],
    evidenceStatus: "FAIL",
  });
  assert.equal(r.choice.action, "park meaning");
  assert.equal(r.thinkers, 19);
  assert.equal(r.journalValid, true);
  assert.equal(plugin.execute({ actions: ["invent scorer"] }).executed, false);
  assert.equal(plugin.execute({ actions: ["park meaning"] }).executed, true);
  assert.equal(plugin.execute({ actions: ["park meaning"] }).executed, false);
  assert.equal(plugin.verifyJournal().valid, true);
});
