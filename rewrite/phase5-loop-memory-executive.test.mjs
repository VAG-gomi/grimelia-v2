import { test } from "node:test";
import assert from "node:assert/strict";
import { phase5Loop, createMemory, executiveRoute } from "./phase5-loop-memory-executive.mjs";

test("phase5 loop replans observed memory executive", () => {
  const memory = createMemory();
  const r = phase5Loop({
    goal: "fix construct instruct learn",
    initialState: "repair build teach",
    hold: ["delete", "send", "spend"],
    memory,
    steps: [
      { candidates: ["analyze", "delete analyze", "cook"], observedState: "repair build analyze", evidenceStatus: "PASS" },
      { candidates: ["instruct", "delete teach", "cook"], observedState: "fix construct instruct learn", evidenceStatus: "PASS" },
    ],
  });
  assert.equal(r.status, "DONE");
  assert.equal(r.route.route, "LOOP");
  assert.equal(r.memoryValid, true);
  assert.equal(memory.recall("fix construct instruct learn").length, 2);
});

test("phase5 stagnation and missing observed UNKNOWN", () => {
  const stagnation = phase5Loop({
    goal: "proof hold learn",
    initialState: "meaning frontier fail",
    steps: [
      { candidates: ["park meaning", "invent scorer"], observedState: "meaning frontier fail", evidenceStatus: "FAIL" },
      { candidates: ["park meaning", "invent scorer"], observedState: "pool preserved", evidenceStatus: "FAIL" },
    ],
  });
  assert.equal(stagnation.status, "UNKNOWN");
  assert.match(stagnation.reason, /stagnation/);
  assert.equal(executiveRoute({}).route, "UNKNOWN");
});
