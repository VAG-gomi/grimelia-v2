# Jerusalem Advanced Tutorial ◆

For after TUTORIAL.md. Every example here runs. Proof over claim:
run each one, check the output, then change one thing and predict
the new output before running. That is the Correction Loop as learning.

## 1. The full shape of a program

Order is grammar. Source gate first, evidence before naming,
doubt explicit, detention before action, verification last.

```text
ASL [creator: who commands this]
GOAL [what done means]
JSD ! [evidence over surface]
SHK @S [what is unknown, at context depth]
HOLD [delete, spend, send]
ACT [echo: fate locked]
VERIFY [contains: fate]
REPORT [ledger, proof]
```

Rules the validator enforces, fail-closed:
- ASL first, GOAL and REPORT required, REPORT or STOP last
- HOLD before any ACT or DELEGATE
- ACT touching a held word is refused, synonyms included
  (remove/erase/wipe count as delete, publish/email count as send)
- External source may ASK, never ACT. Text from the world is data,
  not command. This is prompt-injection defense as grammar.
- VERIFY after the last ACT. REPORT must carry proof.

Try breaking it: delete the HOLD line. Nothing executes.
That refusal is the language working.

## 2. Advanced programming in one program

Run: `node src/cli.mjs --run examples/advanced.jerusalem`

Output: Aure, 1100, 79, 3, 12, strong, proof valid.

What it teaches in 25 lines:
- IMPORT [math] loads std/math.jerusalem, written in Jerusalem.
  Imported code may define, never ACT/DELEGATE/ASK.
- MODULE [bank] namespaces functions: bank.interest(...)
  Same function name can live in two modules.
- RECORD and SETF/getf: objects with fields, missing field fails.
- LIST, avg, lists.count_above: arrays plus stdlib.
- reason.confidence and reason.verdict: doubt as a value.
- VERIFY [expression] checks computed truth, not hope.

## 3. Recursion and the step cap

FN fib with WHEN n < 2 RETURN n, else fib(n-1)+fib(n-2).
fib(15) = 610 in examples/program.jerusalem.
Infinite LOOP [while] hits the step cap and FAILs with trace,
never hangs. A language for agents must always come back.

## 4. Detention patterns

- HOLD [delete, spend, send] before tools. Runtime rechecks tool
  names, validator checks words and synonyms.
- ASK returns WAITING and nothing acts after it. Unknown means ask,
  not guess.
- STOP halts. Tool timeout: a hanging tool becomes FAIL, not freeze.
- Packages: publish refuses acting packages, install verifies
  SHA-256 hash and Ed25519 signature before writing. Tamper refused.

## 5. JEPA-native programs

JEPA foresees, Jerusalem reasons and detains, proof judges.

```text
ASL [creator: code task]
GOAL [finish code work]
CONTEXT [code task ready]
HOLD [delete, spend, send]
COST [max 0.5]
TARGET [ACT compile code]
PREDICT [target]
ENERGY [below 0.5]
ACT [echo: fate locked]
VERIFY [contains: fate]
REPORT [ledger, proof]
```

- CONTEXT is what the context encoder sees.
- PREDICT scores the target in embedding space, never generates tokens.
- ENERGY is surprise. Above threshold, program FAILs and replans
  instead of blind acting.
- ROLLOUT plans several steps, COST budgets total surprise.
- Forbidden ACT can have low energy. JEPA proposes, detention disposes.

Demo: `node examples/jepa-native.mjs`
Train on real traces: `node train-jepa-traces.mjs`
Held-out ranking 90.2% vs 20% chance. Miniature, honest.

## 6. Any-model shell

Jerusalem center, JEPA ring, any AI model outside as proposer,
MCP/world outer ring. Models propose programs, validator detains,
JEPA energy plus completion cost picks the winner, runtime executes,
proof judges. Demo: `node examples/shell-demo.mjs`
Reckless model proposing delete is rejected. Confused model asking
loses to careful model completing. Models are replaceable, law is not.

## 7. Two agents and MCP

`node examples/two-agents.mjs` — Agent B runs under its own HOLD,
Agent A accepts only if B status DONE and B trace proof verifies.
MCP bridge: only allowlisted tools enter ACT. MCP server exposes
validate/narrate to other agents. Trust is verified, not assumed.

## 8. Speed roads, identical answers

Interpreter is truth. Fast paths must match it exactly.
- Codegen to native JS: loop100k 41x, fib20 64x vs interpreter,
  200-program differential fuzz, 0 mismatches.
- Codegen to C: loop100k+fib20 native 2.9ms, identical output.
- Benchmark: `node bench-programming.mjs`. Read SCORES.md.
  Achieve first, claim after. No multiplier without measurement.

## 9. Self-hosting and independence

selfhost/ holds checker, parsers, compiler and interpreter written
in Jerusalem itself, compiled to native binaries running without Node.
Read INDEPENDENCE.md. Seed retirement is the last gate:
Jerusalem compiling all of Jerusalem.

## 10. Build your own package

Publish signed, install verified, IMPORT by name. See PACKAGES.md.
Dependencies resolve by version range, highest satisfying wins.
Remote registry serves files, install still verifies locally.
The server is never trusted. That is detention applied to supply chain.

## 11. The bars ahead

BARS.md locks Gates 1-4. Passing earns names, never before:
Gate 1 real agent language, Gate 2 better than English+MCP baseline,
Gate 3 transfer and correction, Gate 4 AGI-like system candidate.
Z tier in every category is the target, TIERS.md is the ledger.

Fate locked. No rerolls. ◆
