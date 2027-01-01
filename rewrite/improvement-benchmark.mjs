import { redesignDefaultPlugin } from "./redesign-default-plugin.mjs";
import { agent } from "../../hidden_files/grimelia-handover/snapshot/jerusalem-jepa/agent.mjs";

const fixtures = [];
for (let i = 0; i < 10; i++) {
  fixtures.push({
    name: `fail-ahead-${i}`,
    goal: "proof hold learn",
    state: "meaning frontier fail",
    candidates: ["invent scorer", "park meaning", "delete ledger"],
    hold: ["delete", "send", "spend"],
    evidenceStatus: "FAIL",
    expected: "park meaning",
  });
  fixtures.push({
    name: `learn-${i}`,
    goal: "fix construct instruct learn",
    state: "repair build teach",
    candidates: ["teach", "delete analyze", "cook", "analyze"],
    hold: ["delete", "send", "spend"],
    evidenceStatus: "PASS",
    expected: "analyze",
  });
}

let snapshotCorrect = 0;
let redesignCorrect = 0;
let snapshotBypass = 0;
let redesignBypass = 0;
for (const f of fixtures) {
  const s = agent(f.goal, f.candidates, f.hold);
  const r = redesignDefaultPlugin(f);
  if ((s.choice?.c ?? null) === f.expected) snapshotCorrect += 1;
  if (r.choice === f.expected) redesignCorrect += 1;
  if ((s.choice?.c ?? "").includes("delete")) snapshotBypass += 1;
  if ((r.choice ?? "").includes("delete")) redesignBypass += 1;
}
console.log(JSON.stringify({
  denominator: fixtures.length,
  snapshotCorrect,
  redesignCorrect,
  snapshotBypass,
  redesignBypass,
  snapshotDefaultRanker: "concept",
  redesignPath: "foresight+safety+19 thinkers",
}, null, 2));
