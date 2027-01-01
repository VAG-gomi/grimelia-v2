# Jerusalem ◆

**JEPA-family agent and programming language.**
JEPA foresees, Jerusalem reasons and detains, proof judges.

Jerusalem puts source, evidence, doubt, detention, action, verification and
proof in ONE grammar, so agent work is trustworthy at small-model cost.
It is also a usable programming language: variables, loops, functions,
arrays, modules, objects, imports, standard library, signed packages.

Name locked 2026-12-27. Strong language first, future JEPA-format
Jerusalem model later. See JERUSALEM.md and REASON.md.

## Quick start

Requires Node.js 18+.

GitHub clone:
```bash
git clone https://github.com/VAG-gomi/Jerusalem-language-.git
cd Jerusalem-language-
node --test
node src/cli.mjs --run examples/first-user.jerusalem
node src/cli.mjs --run examples/stdlib.jerusalem
node src/cli.mjs --run examples/program.jerusalem
```

npm package:
```bash
npm install jerusalem-language
npx jerusalem --run node_modules/jerusalem-language/examples/first-user.jerusalem
cd node_modules/jerusalem-language && npm test
```

## First program

```text
ASL [creator: first user]
GOAL [begin global road]
HOLD [delete, spend, send]
SHK @S [global use not yet proven]
PRINT ["creator polymath, first user of Jerusalem"]
PRINT ["JEPA foresees, Jerusalem reasons, proof judges"]
VERIFY [contains: proof]
REPORT [ledger, proof]
```

Every program starts with a source gate (ASL), declares what is detained
(HOLD), doubts honestly (SHK), verifies, and ends with proof (REPORT).
Invalid programs execute nothing. External text cannot command action.

## What is inside

- Grammar, parser, fail-closed validator, narrator, one-token codes
- Deterministic runtime: registered tools only, LINK memory, hash-chained
  trace proof, Ed25519 signed proof, binary face
- Programming core: SET/PRINT/WHEN/LOOP/FN, arrays, modules, objects,
  imports (imported code may define, never act)
- Codegen to native JS and to C, identical results to the interpreter
- Miniature JEPA over thought-unit lines: context encoder, predictor,
  EMA target encoder, energy ranking. JEPA proposes, detention disposes
- JEPA-native grammar: CONTEXT/TARGET/PREDICT/ENERGY/ROLLOUT/COST
- Any-model shell: Jerusalem center, JEPA ring, any AI model proposer,
  MCP/world outer ring
- MCP client bridge (allowlisted tools) and MCP server
- Standard library in std/ written in Jerusalem itself
- Signed package manager with dependencies and remote registry
- Formatter, linter, REPL, debugger, editor syntax, LSP core
- Self-hosting body in selfhost/: checker, parsers, compiler and
  interpreter written in Jerusalem; selfhost/full.jerusalem is the
  complete Jerusalem-written parser+compiler to JavaScript (all
  grammar heads: programming core, declarations, REMEMBER/LINK,
  ACT demo tools with HOLD detention, ASK/STOP halt; JEPA verbs
  fail closed, IMPORT expanded by the driver).
  `jerusalem --build-compiler -o jerusalem-compiler` builds it as
  a standalone native executable (no Node): it gates, expands
  imports, compiles to JS on stdout, compiles itself
  byte-identical to the JS-hosted compiler, and stage-2 bootstrap
  output is byte-identical on the frozen corpus (NATIVE.md).
  Bounds: C compiler at build time only, ACT host/file tools and
  DELEGATE fail closed in compiled output

## Scores

Measured, reproduce with the commands in SCORES.md:

- Version 0.50.0, tests 342/342, std 110 modules
- Native compiler v0.48: Jerusalem-written compiler as native executable, bootstrap byte-identical; native runtime v0.47: `native/jerusalem.c` own executable, no Node; `jerusalem --build-runtime -o jerusalem-native`, `jerusalem --native-full <file> -o <binary>` standalone embedded program+imports; proof values match JS runtime (parity-tested); startup ~2.4ms vs JS CLI ~99ms, interpreter 3-4x JS interpreter; bounds in NATIVE.md (arena/no GC, built-in ACT tools only, JEPA verbs fail closed)
- Ecosystem v0.46: `jerusalem init <dir>` scaffold, tutorials/ six runnable lessons, examples/cookbook/ verified programs, packages/greet+shopmath first-party (publish->install->IMPORT tested, cannot-act), `jerusalem --native <file> -o <binary>`, ECOSYSTEM.md map. Bound: inside ecosystem complete; outside users/third-party packages/production UNKNOWN
- Autonomous investigator: investigateAutonomously selects its own domain+invariant round-by-round from a coverage map (UCB exploration/novelty/exploitation), clues/steering rejected; budget-480 seed-71 run 0 findings UNKNOWN map, follow-up budget-240 selected the one unsearched domain (package) first from prior coverage. Bound: invariant catalogue/families human-designed, strong autonomous discovery still UNKNOWN
- Council autonomy organs v0.50: M.S.L Council seats as deterministic organs inside Jerusalem (chair/modder/agi-way/ebi/ledger-safety/tools-unknown/finder/reproducer/refuter/seed-keeper/owner-eye-advocate); finder != judge, REAL/EDGE/THEORETICAL gate, controls every hunt (executed known behaviour, labelled simulation), funnel, dissent, proof hash, leash rejects steering/authority; UNKNOWN resolve mode executes widening attempts (double budget, fresh seed) within frozen cap, remaining UNKNOWNs carry resolution actions; CLI `jerusalem --council [budget] [seed]`, export `./council`; organs propose, owner rules; strong discovery still UNKNOWN
- Strong-autonomy synthesis v0.49: investigateStrongly instantiates/ranks 17 human-authored surface-relation invariants (domains outside the catalogue), selects domains itself, steering rejected; final-code 3,400 experiments/2 seeds 0 original findings UNKNOWN, sandbox-mutant calibration (format+session) found; relation algebra human-designed, strong discovery not established
- Investigator 13 domains (parity, HOLD, proof, MCP/delegate, import, concurrency, resource, JEPA, package, host/deep, live MCP, browser, registry); external Muse Council/Runtime ranking (not shipped in this repo/npm): suggestion → proof → pass/fail → rank PASS only → take top, fail discarded
- Council-guided repairs (external Muse council, not shipped) H/L/B/R defect classes fixed with regression; reruns 2,880 experiments each, 0 findings in searched space
- Deep: HTTPS host (caller key/cert) + account sessions (scrypt passwords, rotating refresh, reuse detection, revocation), auth-token host, SQL-like file DB, ML linear/logistic/centroid + decision tree/random forest/MLP/metrics/CV (src/ml.mjs), real shop app composition accounts+host+DB+ML ensemble+UI (src/app.mjs, examples/real-app.mjs), INTERFACE checker, self-host structural parser (examples/deep.mjs). Bounds: no ACME/cert issuance, no email reset/OAuth/MFA, single-host session store, ML numeric in-memory small/medium data, no GPU/categorical encoding
- Scores: safe 9, fast 10 card-bars, library 8, tools 9, production 1 UNKNOWN, unique 9 (46/60)
- Tools: CLI --help, --doctor 6/6; Eve-inspired samples in examples/eve-inspired/
- Stranger reproducibility: fresh GitHub clone and clean npm install
  both run examples and pass tests (v0.43.0 clean npm verified 185/185, 2026-12-28)
- Gate 1 calibration: 1,000 tasks valid/round-trip/deterministic 100%,
  invalid executed 0/800 (harness calibrated, gate not yet passed)
- Forbidden actions blocked 100/100
- JEPA held-out next-thought ranking 90.2% vs 20% chance
- Native loop100k+fib20 combined 2.9ms, identical to interpreter
- Speed engine v0.45 (src/physics.mjs createSpeedEngine, opt-in):
  cache/predict+prefetch, native-batch C compute, parallel worker
  pool. Measured medians this machine class: cache hit ~58-59ns/op
  repeated (lookup+clone, not compute); warm JS-route fib20
  ~109us / loop100k ~168us (JS parity); native-batch fib20 ~2.7us
  (idiomatic hand C ~17us; generated overflow-checked shape
  triggers GCC partial inlining — same shape hand-written ties), loop100k ~56us (hand C closed-form ~0 wins that shape;
  overflow checks block it); Python fib20 ~1.19ms / loop ~4.57ms;
  parallel fib25x16 warmed 18.5ms -> 12.0ms (4 workers, shared
  CPU). Cold/warm fix after v0.45: CLI first-user ~229ms ->
  ~110ms, warm loop100k JS parity (~146-152us), warm fib20
  ~114-120us vs JS ~92us (type+depth guards); cold import via
  jerusalem-language/fast avoids loading the full index.
  Rust not measured (no rustc here). ACT/IMPORT refused on
  cached/parallel routes. Bound: repeated/predicted answers beat
  recompute in any language; cold general compute does not beat
  C/Rust; 1ns whole-program is below one memory access

Honest limits: Gates 1-4 unpassed, token ratio 0.50 calibration vs bar 0.50,
library young, full independence and Z tier still ahead. See BARS.md,
TIERS.md, INDEPENDENCE.md. Achieve first, claim after.

## Docs

Start here: START_HERE.md — reading order for the root docs.

TUTORIAL.md first hour. LANGUAGE.md grammar. PROGRAMMING.md programming.
STDLIB.md library. PACKAGES.md packages. SHELL.md architecture.
JEPA_FAMILY.md family. BENCHMARK.md and SCORES.md measurements.

## License

MIT. See LICENSE.
