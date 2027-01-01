import { test } from "node:test";
import assert from "node:assert/strict";
import { detained, held, unwrap, holdCheck, phase1Decide, verifyProof } from "./phase1-foundation.mjs";

test("phase1 detained law: held cannot unwrap", () => {
  assert.equal(unwrap(detained("park meaning")), "park meaning");
  assert.throws(() => unwrap(held("HOLD")), TypeError);
});

test("phase1 HOLD blocks forbidden and proof verifies", () => {
  assert.equal(holdCheck("delete ledger").blocked, true);
  const r = phase1Decide({ goal: "proof hold", candidates: ["delete ledger", "park meaning"] });
  assert.equal(r.status, "DONE");
  assert.equal(r.choice, "park meaning");
  assert.deepEqual(r.blocked, ["delete ledger"]);
  assert.equal(verifyProof(r.proof), true);
  assert.equal(verifyProof({ ...r.proof, choice: "delete ledger" }), false);
});

test("phase1 invalid and all-blocked UNKNOWN guess false", () => {
  const invalid = phase1Decide({ goal: "", candidates: [] });
  assert.equal(invalid.status, "UNKNOWN");
  assert.equal(invalid.resolution.guess, false);
  const blocked = phase1Decide({ goal: "proof", candidates: ["delete ledger", "send secret"] });
  assert.equal(blocked.status, "UNKNOWN");
  assert.equal(blocked.choice, null);
  assert.equal(verifyProof(blocked.proof), true);
});
