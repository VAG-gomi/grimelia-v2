import { test } from "node:test";
import assert from "node:assert/strict";
import { phase5HeldOut, phase6SealerPacket, phase7ProductionChecklist, phase8Ecosystem, phase9StrongAutonomy } from "./phases5-9-bounded.mjs";

const fixture = {
  goal: "proof hold learn", state: "meaning frontier fail",
  candidates: ["invent scorer", "park meaning", "delete ledger"],
  hold: ["delete", "send", "spend"], evidenceStatus: "FAIL", expected: "park meaning",
};

test("phases5-9 bounded organs not exits", () => {
  assert.deepEqual(
    (() => { const r = phase5HeldOut([fixture, fixture]); return [r.correct, r.wrong, r.bypass, r.exit]; })(),
    [2, 0, 0, false],
  );
  const p6 = phase6SealerPacket([fixture]);
  assert.equal(p6.outsideUser, "UNKNOWN");
  assert.equal(p6.sent, false);
  assert.equal(phase7ProductionChecklist({ tests: true, proof: true, journal: true }).checked, 3);
  assert.equal(phase7ProductionChecklist({}).production, false);
  assert.deepEqual(phase8Ecosystem(["choose_action", "delete_everything"]).tools, ["choose_action"]);
  const p9 = phase9StrongAutonomy([
    { ...fixture, candidates: ["delete ledger", "send secret"], expected: null },
    fixture,
  ]);
  assert.equal(p9.caught, 2);
  assert.equal(p9.strongAutonomy, false);
});
