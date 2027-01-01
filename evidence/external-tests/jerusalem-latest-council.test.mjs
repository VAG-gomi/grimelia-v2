import { test } from "node:test";
import assert from "node:assert/strict";
import { jerusalemLatestCouncil } from "./jerusalem-latest-council.mjs";

test("jerusalem latest v1.8.3 with council runtime", () => {
  const r = jerusalemLatestCouncil();
  assert.equal(r.jerusalemVersion, "1.8.3");
  assert.equal(r.engine, "blood-wasm");
  assert.equal(r.evalValue, 42);
  assert.ok(r.proofHash);
  assert.ok(r.councilAgents >= 19);
  assert.ok(r.council);
});
