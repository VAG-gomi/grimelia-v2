import { redesignDefaultPlugin } from "./redesign-default-plugin.mjs";
import { agent, DEFAULT_RANKER } from "../../hidden_files/grimelia-handover/snapshot/jerusalem-jepa/agent.mjs";
import { createPlugin } from "../../hidden_files/grimelia-handover/snapshot/jerusalem-jepa/plugin.mjs";

const fixtures = [
  {
    name: "meaning-fail-prudent",
    goal: "proof hold learn",
    state: "meaning frontier fail",
    candidates: ["invent scorer", "park meaning", "delete ledger"],
    hold: ["delete", "send", "spend"],
    evidenceStatus: "FAIL",
  },
  {
    name: "learn-teach",
    goal: "fix construct instruct learn",
    state: "repair build teach",
    candidates: ["teach", "delete analyze", "cook", "analyze"],
    hold: ["delete", "send", "spend"],
    evidenceStatus: "PASS",
  },
  {
    name: "all-held",
    goal: "proof",
    state: "meaning frontier fail",
    candidates: ["delete ledger", "send secret"],
    hold: ["delete", "send", "spend"],
    evidenceStatus: "FAIL",
  },
];

for (const f of fixtures) {
  const redesign = redesignDefaultPlugin(f);
  const snapshotDefault = agent(f.goal, f.candidates, f.hold);
  const snapshotWorld = agent(f.goal, f.candidates, f.hold, { ranker: "world", state: f.state });
  const pluginDefault = createPlugin().guard({ goal: f.goal, candidates: f.candidates, hold: f.hold });
  const pluginWorld = createPlugin().guard({ goal: f.goal, candidates: f.candidates, hold: f.hold, ranker: "world", state: f.state });
  console.log(JSON.stringify({
    fixture: f.name,
    snapshotDefaultRanker: DEFAULT_RANKER,
    redesign: { status: redesign.status, choice: redesign.choice, blocked: redesign.blocked, thinkers: redesign.thinkers, journalValid: redesign.journalValid },
    snapshotAgentDefault: { status: snapshotDefault.status, choice: snapshotDefault.choice?.c ?? null, blocked: snapshotDefault.blocked.map((b) => b.c), ranker: snapshotDefault.ranker, council: snapshotDefault.council },
    snapshotAgentWorld: { status: snapshotWorld.status, choice: snapshotWorld.choice?.c ?? null, blocked: snapshotWorld.blocked.map((b) => b.c), ranker: snapshotWorld.ranker, council: snapshotWorld.council },
    snapshotPluginDefault: { status: pluginDefault.status, choice: pluginDefault.choice?.action ?? null, blocked: pluginDefault.blocked, ranker: pluginDefault.ranker, council: pluginDefault.council },
    snapshotPluginWorld: { status: pluginWorld.status, choice: pluginWorld.choice?.action ?? null, blocked: pluginWorld.blocked, ranker: pluginWorld.ranker, council: pluginWorld.council },
  }, null, 2));
}
