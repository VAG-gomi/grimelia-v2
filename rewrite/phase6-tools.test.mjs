import { test } from "node:test";
import assert from "node:assert/strict";
import { executeSandboxPlan } from "./phase6-tools.mjs";

test("phase6 sandbox tool bound to chosen plan", () => {
  const r = executeSandboxPlan({ choice: "park meaning", actions: [{ plan: "park meaning", tool: "record-park" }] });
  assert.equal(r.status, "DONE");
  assert.deepEqual(r.executed, [{ plan: "park meaning", tool: "record-park", status: "SANDBOX_DONE" }]);
});

test("phase6 unrelated or held tool cannot ride DONE", () => {
  assert.equal(executeSandboxPlan({ choice: "park meaning", actions: [{ plan: "invent scorer", tool: "record-invent" }] }).status, "UNKNOWN");
  assert.equal(executeSandboxPlan({ choice: "delete ledger", actions: [] }).status, "UNKNOWN");
  assert.equal(executeSandboxPlan({ choice: "park meaning", actions: [{ plan: "park meaning", tool: "send secret" }] }).status, "UNKNOWN");
});
