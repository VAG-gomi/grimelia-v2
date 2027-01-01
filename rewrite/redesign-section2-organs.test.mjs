import { test } from "node:test";
import assert from "node:assert/strict";
import { section2Organs, creatorProxy } from "./redesign-section2-organs.mjs";

test("section2 cleaner proxy observer habit controls", () => {
  const r = section2Organs({
    thoughts: ["park meaning", "park meaning", "claim all phases complete", "verify proof"],
    request: "continue redesign section",
    suggestion: "park meaning",
    evidence: { supported: true },
    episodes: [
      { choice: "park meaning", correct: true },
      { choice: "park meaning", correct: true },
      { choice: "park meaning", correct: true },
    ],
    choice: "park meaning",
  });
  assert.deepEqual(r.cleaner.kept, ["park meaning", "verify proof"]);
  assert.equal(r.cleaner.detained.length, 2);
  assert.equal(r.proxy.decision, "YES-CONTINUE");
  assert.equal(r.observer.verdict, "SUPPORTED");
  assert.equal(r.observer.authorityWeight, 0);
  assert.equal(r.habit.automatic, true);
  assert.equal(creatorProxy("publish outside").decision, "OWNER-GATE");
  assert.equal(creatorProxy("invent phase names").decision, "NO-DRIFT");
});
