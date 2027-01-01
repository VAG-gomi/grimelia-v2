import { test } from "node:test";
import assert from "node:assert/strict";
import { singularityCycle } from "./phase10-at-phase4-loop.mjs";

test("phase10 singularity loop active at phase4 cycle", () => {
  const r = singularityCycle({ cycle: 1 });
  assert.equal(r.phase10ActiveAtPhase4, true);
  assert.equal(r.phase4Percent, 80);
  assert.equal(r.guardChoice, "park meaning");
  assert.equal(r.thinkers, 19);
  assert.equal(r.journalValid, true);
  assert.equal(r.bypass, 0);
  assert.equal(r.defectsCaught, 2);
  assert.match(r.nextPrompt, /Cycle 2/);
  assert.equal(r.productionSingularity, false);
});
