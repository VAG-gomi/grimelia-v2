// Jerusalem Rewritten latest + Council runtime integration.
// Uses local v1.8.3 CLI and MSL Council runtime; no Jerusalem development.
import { execFileSync } from "node:child_process";
import { runCouncil, AGENTS } from "../../../../msl-council-skill/runtime/src/council.mjs";

const CLI = new URL("../../../../jerusalem-rewritten/host/cli.mjs", import.meta.url).pathname;

function jerusalem(command, payload) {
  const out = execFileSync("node", [CLI, command], {
    input: payload === undefined ? "" : JSON.stringify(payload),
    encoding: "utf8",
    timeout: 30000,
  });
  return JSON.parse(out);
}

export function jerusalemLatestCouncil(question = "Phase 4 meaning evidence unknown, what next?") {
  const version = jerusalem("version");
  const evalResult = jerusalem("eval", { source: "return 6*7;" });
  const council = runCouncil(question);
  return {
    jerusalemVersion: version.version,
    plusVersion: version.plusVersion,
    engine: version.engine,
    organs: version.organs,
    evalValue: evalResult.value,
    proofHash: evalResult.proof?.hash ?? null,
    councilAgents: AGENTS.length,
    council,
  };
}
