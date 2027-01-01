# Changelog

## v0.50.0 — 2026-12-28
Council autonomy organs: the M.S.L Council skill seats become
deterministic machine organs inside Jerusalem (src/council.mjs):
chair (card/caps/gates, no vote), modder, agi-way (visible
baseline first), ebi (evidence veto), ledger-safety (safety veto),
tools-unknown, finder (strong-autonomy loop, steering rejected),
reproducer (evidence-hash recompute), refuter (kills duplicate /
vacuous / intended / artefact / finder==judge claims),
seed-keeper (known-bad/known-good controls every hunt, executed
known behaviour labelled simulation; failure discards the count),
owner-eye-advocate (packet, UNJUDGED). REAL/EDGE/THEORETICAL gate:
THEORETICAL never counts, severity only after REAL/EDGE, funnel
claimed->deduped->reproduced->confirmed->fixed(0)->reverified(0):
organs propose fixes, owner rules, no self-adopt/bar-move/eye-spend.
UNKNOWN resolve mode: while verdict is UNKNOWN and the frozen
resolve cap remains, organs execute the cheapest next experiment
themselves (double budget, fresh seed, re-rank; default 2 resolve
rounds, total cap disclosed in the card); remaining UNKNOWNs each
carry a resolution action (run-search / widen-search /
cannot-resolve-inside / permanent-bound / classify-first), never
resolved by guessing. CLI: jerusalem --council [budget] [seed];
export ./council. Bounds: relation algebra, generators and organ
rules human-designed; controls are simulation, not blind
planted-code seeds; strong autonomous discovery, production,
outside user, jobs still UNKNOWN. Scores unchanged 46/60.

## v0.49.0 — 2026-12-28
Strong-autonomy synthesis: the investigator loop now instantiates
and ranks human-authored surface-relation invariant pairs.
synthesizeInvariants pairs shipped surfaces
(runtime, validator, formatter, compact/binary encoding, speed
cache, session, selfhost compiler, native runtime, ecosystem
init, signed proof) with a metamorphic relation algebra
(determinism, alpha-rename, comment/whitespace, dead-SET,
independent-reorder, validator soundness, format idempotence,
compact/binary round-trip, cache isolation, predict/prefetch,
parallel equivalence, session equivalence, compiler/native
parity, signed-proof tamper, init refusal) into 17 invariants
whose domains are outside the human catalogue; statement and
falsifier are loop-generated. investigateStrongly ranks them by
novelty+coverage UCB and selects domains itself; caller
domain/invariant/relation/surface/clue steering is rejected.
Findings are shrunk, reproduced twice, deduped. Evidence: final-code 3,400 generated experiments over 2 fresh
seeds on original code (earlier pre-final runs disclosed in
report), 0 confirmed findings — verdict UNKNOWN-searched-no-counterexample,
strong autonomous discovery NOT established. Calibration: sandbox mutants (formatter non-idempotent;
session output injection; planted only in copies, removed
after) both found; known-good original clean. Independent
refuter killed invention wording, session-blindness and
vacuous-counting; all fixed before release.
Refuter artefact killed: native PRINT list/-0 candidates were an
oracle formatting error (String vs CLI console.log inspect), fixed
in the experiment oracle, not in Jerusalem. Bounds: pairs, relation
algebra and program generators human-designed; loop
instantiates/ranks pairs and selects domains, not new relations.
Scores unchanged 46/60; production/autonomy UNKNOWN.

## v0.48.0 — 2026-12-28
Complete Jerusalem-written compiler + native compiler
executable. selfhost/full.jerusalem now handles every grammar
head: programming core, declarations (roots/PLAN/CONTEXT/
TARGET/COST), REMEMBER/LINK memory, ACT built-in demo tools
(echo/add/upper/count) with HOLD detention in emitted JS,
ASK/STOP halt, PREDICT/ROLLOUT/ENERGY fail-closed (native
parity bound); IMPORT expanded by the driver (declaration-only,
containment) before compilation. jerusalem --build-compiler
-o jerusalem-compiler embeds the Jerusalem compiler in a
standalone native binary (no Node): gates input (invalid emits
no JS), expands imports, prints emitted JS raw;
jerusalem-native --compile does the same from selfhost/.
Bootstrap proof tested: native compiler output on frozen
8-program corpus and on full.jerusalem itself byte-identical
to JS-hosted self compiler; stage-2 byte-identical corpus JS;
native self-compile ~2.6s. Placeholder input encoding +
decode_lines (chr-join encoding retained O(n^2) arena copies);
compile mode trace-none (JS host mirror); exec_range loop
state range-sized (program-sized cost ~84KB arena per FN call
and blocked native self-compile); env names not duplicated.
Bug fixed: STOP was unreachable (validator required REPORT and
forbade anything after STOP) in JS/native/browser validators.
Bounds: C compiler at build time only; ACT host/file tools and
DELEGATE fail closed in compiled output; JEPA verbs fail
closed; scores unchanged 46/60; autonomy/production UNKNOWN.
Independent Council refuter hunt (6 REAL + 4 EDGE confirmed, ~65
differential cases, controls PASS) fixed before release: compound/
camelCase HOLD detention, retroactive HOLD, REMEMBER/LINK last +
form validation, control-char escape encoding, imported HOLD
divergence, native arena wall (stack call args; 2,000-SET program
and self-compile inside cap), NBSP trim, CLI compile/check mode
confusion, malformed ACT error. Bounds kept: ACT demo tools only,
DELEGATE/host tools and JEPA verbs fail closed, ASK/STOP halt via
runCompiledJs sentinel (emitted JS not standalone-runnable for
halt output), NUL byte native bound, scores unchanged 46/60.
Tests 328/328.

## v0.47.0 — 2026-12-28
Full native runtime: native/jerusalem.c single-file C
interpreter, own executable, no Node at run time. Mirrors JS
reference semantics: ASL gate, fail-closed validator, HOLD
detention at capability boundary, programming core with lexical
closures, lists/records/modules, declaration-only imports with
containment, all 35 builtins, REMEMBER/LINK memory, VERIFY,
SHA-256 hash-chained proof (proof values match JS runtime for
same program; parity exact stdout+exit on shipped programs +
semantics corpus). jerusalem --build-runtime -o jerusalem-native;
jerusalem --native-full <file> -o <binary> standalone embedded
program+resolved imports (runs env-empty, no file/std tree);
buildNativeRuntime/buildNativeProgram API (overwrite/symlink
refused). Native ACT: built-in classified demo tools + file
tools under --files-dir (containment/symlink law); host JS
tools/delegates/JEPA verbs fail closed. Measured medians:
binary ~121KB, startup first-user ~2.4ms vs JS CLI ~99ms,
interpreter loop100k ~410ms vs JS interpreter ~1371ms, fib20
~186ms vs ~707ms (bench-native.mjs). Bounds: C compiler at
build time only, arena allocation/no GC, call depth cap 600,
upper/lower ASCII+Latin-1. JS runtime REPAIR/FAIL-import
results now carry memory/vars/steps/traceValid fields.
Scores unchanged 46/60; autonomy/production UNKNOWN.
Tests 320/320.

## v0.46.0 — 2026-12-28
Ecosystem completeness (inside): jerusalem init scaffold
(refuses non-empty/symlink/bad names), tutorials/ six runnable
lessons + examples/cookbook/ four verified programs (all DONE
by test), packages/greet+shopmath first-party signed packages
(publish->install->IMPORT proven, cannot-act enforced),
jerusalem --native <file> -o <binary> persistent native build
(C subset, trusted host, overwrite refused without --force),
--tutorials/--examples listing, ECOSYSTEM.md map, FIRST_USER
10-minute kit. Includes cold/warm speed fix below. Bound:
outside users, third-party packages, hosted registry at scale
and production trust remain UNKNOWN. Tests 312/312.

## Included — cold/warm speed fix
Generated JS emits only referenced helpers/builtins (loop100k
code 10.6KB -> 1.5KB); step cap checked per 1024 loop iterations
with exact step sync at loop end/RETURN (cap throw may lag
<1024 iterations, as interpreter); pure-operand inline type
guards without temps; CLI imports modules directly instead of
index (doctor lazy), runAuto loads runtime lazily; light package
entries ./fast ./runtime ./speed for cold import. Measured
medians: CLI first-user ~229ms -> ~110ms; warm loop100k
~162us -> ~146-152us (JS parity); warm fib20 ~114-120us vs JS
~92us (type+depth guards remain). Package-root cold import
unchanged by design; use jerusalem-language/fast cold.


## v0.45.0 — 2026-12-28
Speed version. createSpeedEngine one door four routes: cache/
predict+prefetch physics, native-batch C compute (runBatch/
benchmarkNativeCompute: generated C main renamed, called reps
times in-process, PRINT sunk, timed inside C; compile paid once
(~226-235ms total spawn+batch, both reported), spawn parity proven separately), parallel worker
pool runManyParallel (main-thread gate validation, order kept,
vars data-only, ACT/DELEGATE/ASK/IMPORT refused). Measured
medians (shared-CPU cell, Node 24): cache hit loop/fib ~59/58ns;
warm route 168/109us vs JS 147/93us, Python 4573/1192us;
native-batch loop ~55.7us, fib20 ~2.7us vs idiomatic hand C
loop closed-form ~0 / fib20 ~17.4us (generated overflow-checked
shape triggers GCC partial inlining; same shape hand-written
ties ~2.6us; scaling fib22/25 checked, not constant-fold); parallel
fib25x16 warmed sequential 18.5ms -> 12.0ms 4 workers. Rust NOT
measured (rustc absent). Bounds: repeated/predicted beats
recompute; cold loop loses to hand-C closed form; parallel wins
only warmed heavy batches, machine-dependent; strong autonomy/
production UNKNOWN. Tests 301/301.

## Unreleased — speed physics + speed codegen
Speed physics (src/physics.mjs, opt-in, no existing route changed):
createSpeedPhysics precompute/cache (LRU, clone-isolated, ACT/
DELEGATE/ASK/IMPORT refused), Markov predictNext/prefetchNext
(wrong guess only wastes a prefetch), compileNative Jerusalem->C
->cc -O3 -march=native (fallback recorded, trusted-host only,
subset rejection explicit), benchmarkNs/benchmarkPhysics honest
ns/op with sink. 100ns balance: hit path culprits removed
(re-validation, per-hit LRU Map churn -> clock eviction, WeakMap
deep clone for flat results -> slice/spread with nested deep-clone
fallback, Map lookup -> direct last-answer slots + pair-register
prediction counting). Measured steady-state median cache hit
loop100k ~57ns, fib20 ~49ns, alternating ~73ns (median of
medians, 5 fresh processes, reps 50000/batches 11/warmup 10000)
vs warm fib20 ~108us / loop100k ~166us; native spawn ~2.4-2.6ms,
compile ~82-111ms once. Bound: cache-hit is lookup+clone, not
compute; 1ns whole-program impossible on this hardware class;
benchmarkPhysics warmup 2000 disclosed (steady state).
Tests 295/295.

## Unreleased — speed codegen
Council speed hunt (REAL/EDGE gate, refuter, controls): promoted
top-level locals, inline numeric ops with temps, direct known-FN
calls, factory-hoisted FN definitions (JIT feedback survives runs),
catch-based depth restore (try/finally was fib culprit), warmFast
two-pass tier-up. Loop100k 6.92ms -> ~0.16ms warmed (bimodal V8
tier, up to ~0.9ms in some processes), fib20 1.54ms -> ~0.11ms,
JS parity on these shapes; 1ns whole-program impossible (one CPU
cycle ~0.3ns, memory/function call alone exceed it). Tests 283/283.
Bound: vars sync is a copy for promoted globals (host mutation of
vars.x does not feed back into FN reads).

## v0.44.0 — 2026-12-28
Upgraded Council hunt3 repairs (26 REAL + 18 EDGE, controls PASS):
core string-coercion/canonical display (no host source leak), 1e999,
circular trace, browser parens, C fallthrough/arg-eval/redeclare,
import symlink+cache, checkTypes AST, traceMode/caps validation,
coverage validation, concurrent-run serialisation, fast/selfhost
depth cap 1000; fileTools symlink/sibling escape, renderUi
rel/textOf, async routes, empty auth fail-open, listen reject,
account TTL, publish self-verify, diamond-linear install (shared
stubs), canonical manifest signing, shop label law, ML label
identity, FileDb JSON law, MCP line bound; compact round-trip
unambiguous, head lists derived, doctor async + CLI exit, formatter
comments, linter scopes, LSP ranges, binary corruption, REPL
REPORT head, CLI import-dir, tutorial, std pi, install.sh, exports
subpaths. Rerun seeds 101/102/103 budget 960: 2,880 experiments,
0 findings. Tests 277/277. Bounds: strong autonomy/production
UNKNOWN; doctor() is now async; install shared-dep stubs; shop
needs both labels.
Council bug hunt round 2 repairs (26 groups): selfhost expression
parser (no host passthrough), browser canonical gate, single namespace
+ strict operators/numbers/arity/indices, MODULE/FN scoping, C name
mangling; package/proof trust-root pinning (trustedKeys, TOFU bound),
MCP client/server hardening, symlink-safe writes, HTTP body limit,
renderUi attribute allowlist, dep cycle/rollback, SQL tokenizer/proto
safety, semver caret 0.x; lint/types/session/doctor/completions and ML
label/option validation. Investigator families added: parity
host-name/namespace/module/strict-op/malformed-number, host http-body,
extended ui-dangerous/ml-invalid. Rerun seeds 101/102/103 budget 960:
2,880 experiments, 0 findings. Tests 232/232. Bounds: strong
autonomy/production UNKNOWN; first-contact package trust is TOFU
unless trustedKeys pinned; IMPORT/ACT browser/selfhost fail closed.
Council bug hunt v0.43 repairs (10 findings): len/sum/get list-only on
every backend (tlen is string length; browser gained the standard
builtins table); nested FN lexical capture in interpreter + JS codegen
(recursion-safe, SET shadows); selfhost no-space assignment
(`LIST [xs=3,1]`, `SET [x=10]`, `RECORD [r=a: 5]`); HTTP host method
allowlist (default GET/POST, explicit opt-in for others, 405 + Allow);
renderUi safe tag/URL allowlist (script/iframe/srcdoc/style and
javascript:/data:text/html never pass); CLI usage/file errors are clean
exit-2 lines, no stack traces; account usernames case-insensitive
(canonical lowercase subject, legacy file migration, no case
duplicates); MCP server/client identity from package.json
(jerusalem-language + version, no stale GRIM); restore() validates
snapshot atomically (bad types throw, prior state untouched);
completions() TypeError on non-string prefix. Investigator families
added: parity capture/len-type/spacing, browser capture/spacing,
host http-method/account-case/ui-dangerous, live-MCP identity.
Bounds: strong autonomy/production still UNKNOWN.

## v0.43.0 — 2026-12-28
Strong-autonomy selection: investigateAutonomously/coverageMap/
selectInvariant — loop selects own domain+invariant from coverage map
(UCB exploration + family novelty + findings exploitation), caller
clues/domain steering rejected, selection log + UNKNOWN map +
evidence hash. Runs: budget 480 seed 71, 12 self-selected rounds,
0 findings; budget 240 seed 72 with prior coverage selected the sole
unsearched domain (INV-PACKAGE) first, 0 findings. Bounds: invariant
catalogue/families human-designed, loop does not invent invariants —
strong autonomous discovery and production remain UNKNOWN. Tests 185/185.
TLS/accounts: createHttpHost tls {key,cert} HTTPS option (TLSv1.2+);
createAccountStore register/login, scrypt passwords, rotating refresh
with reuse detection, logout/revoke-all, expiry, optional file store;
opt-in /auth/* routes; investigator host families tls-https,
tls-bad-options, account-login/wrong-password/refresh-rotate/
refresh-reuse/revoke/expired. Bounds: caller supplies certificates
(no ACME), no email reset/OAuth/MFA, single-host sessions,
autonomy/production UNKNOWN.
Deep ecosystem/ML: src/ml.mjs decision tree (CART/Gini), seeded random
forest (bootstrap, feature subsampling, OOB), MLP (tanh/softmax,
standardised, XOR-capable), evaluateClassifier/trainTestSplit/
crossValidate; finite-number validation across ML trainers (NaN/Infinity
rejected). src/app.mjs createShopApp real-app composition: accounts +
HTTP host under HOLD/proof + file DB/SQL + ML ensemble score + detained
payment + escaped dashboard (examples/real-app.mjs). Investigator host
families ml-tree/ml-forest/ml-mlp/ml-metrics/app-real. Bounds: numeric
in-memory ML, single-host app, seed training data, autonomy/production
UNKNOWN.
Full self-host: selfhost/full.jerusalem parser+compiler written in
Jerusalem emits JavaScript for the programming core; src/selfhost.mjs
compileWithSelfhost/runWithSelfhost/bootstrapSelfhost; frozen
8-program corpus (selfhost/corpus.mjs, sha256-locked) parity vs
interpreter, bootstrap byte-identical self-compile. New string
builtins substr/indexof/charat/chr/codeat (interpreter + JS codegen;
C subset rejects them explicitly). Bounds: subset only (no
ACT/IMPORT/MODULE/JEPA), div/mod-by-zero and &&/|| value semantics
differ outside conditions, FN locals set-before-read, seed on Node,
autonomy/production UNKNOWN. Tests 181/181.

## v0.42.0 — 2026-12-28

Council/Runtime release prep: investigator expanded to 13 domains (host/deep, live MCP, browser, registry added); real findings H-01/H-02, L-01/L-02, B-01..B-07, R-01..R-10 fixed defect-class with regression tests, each rerun 2,880 experiments 0 findings in searched space. Tests 166/166. Bounds: generator families human-designed, loop chose seeded instances — strong autonomous discovery UNKNOWN; production users UNKNOWN; npm/GitHub Release are owner account steps.

## v0.41.0 — 2026-12-28

Deep card: auth-token HTTP host (HMAC bearer, expiry), SQL-like query subset on file DB, ML classification (logistic + centroid), INTERFACE checker with extends + runtime/codegen declaration, self-host structural parser. Tests 149/149. Bounds: no TLS/users/refresh, no JOIN/transactions, checker-level interfaces, autonomy/production UNKNOWN.

## v0.40.0 — 2026-12-28

Investigator 9 domains incl package manager, budget-480 run, deepened order/cart/report. Autonomy UNKNOWN, production UNKNOWN.

## v0.39.0 — 2026-12-28

EXAM-001/003 repairs: codegen parity, HOLD capability boundary, C safety subset, tests 121/121. Autonomy UNKNOWN.


## v0.38.0 — 2026-12-28

Fast card-bars 10, tools CLI help/doctor, library 106 std + Eve-inspired samples, std import cache, deepened money/delivery/discount. Safe 9, library 8, tools 9, production 1 UNKNOWN, unique 9.


## v0.37.0 — 2026-12-28
Five-score work: runAuto fast route, Eve-inspired reactive facts, doctor tools, real-work std money/cart/report/order/inventory (104 modules), safety suite. Tests 105/105. Production users UNKNOWN.

## v0.36.0 — 2026-12-28
Token proof road: larger-task diagnostic ratio 0.465, fresh larger20
20/20 ratio 0.164 PASS bounded, independent 200-task card, 200-task
run 200/200 proof 200/200 doubt 40/40 ratio 0.325 PASS bounded
(self-run generated families, not independent proof). Tests 93/93.

## v0.35.0 — 2026-12-28
Session header fix for Fresh20 token failure: ASL/GOAL/HOLD ceremony paid
once per agent session via createSession, compact model face counted.
Diagnostic on burned Fresh20: tokens 1037 -> 270 total, ratio 3.282 ->
0.854 vs short English; still above 0.70 bar on tiny tasks, not claimed
as pass. Every task still validated and proofed. Tests 93/93.

## v0.34.0 — 2026-12-28
Tests shipped in npm package. Stranger reproducibility verified:
fresh GitHub clone and clean npm install both run examples and
pass tests 91/91.

## v0.33.0 — 2026-12-27
Library 50 std modules, native modules/records/strings,
compiler parity, stdlib behaviour all modules, EXAM-003.

## v0.32.0 — 2026-12-27
Examination release. EXAM-002 fixes, phases 1-10 baseline and
specification, Gate 1 fresh-style paraphrase exam 1000/1000,
Gate 2 token ratio 0.50 calibration, library 11 std modules,
native C while/SETAT, tests 86/86, npm jerusalem-language live.

## v0.31.0 — 2026-12-27
Standalone native binaries for checker, parser, generic compiler and
interpreter, running without Node. Published to GitHub, fresh-clone
verified, tests 77/77.

## v0.23.0 — 2026-12-27
JEPA trained on real Jerusalem traces; held-out ranking 88.8%.

## v0.18.0 — 2026-12-27
Package dependencies, debugger, editor syntax, Gate 2 harness,
browser playground.

## v0.14.0 — 2026-12-27
Signed package manager. Detention law for packages.

## v0.13.0 — 2026-12-27
Standard library: builtins plus std/ modules in Jerusalem.

## v0.12.0 — 2026-12-27
Objects and file imports. Programming core complete.

## v0.7.0 — 2026-12-27
Usable programming language plus benchmark hardening.

## v0.5.0 — 2026-12-27
JEPA-native grammar. Name locked: Jerusalem.

## v0.1.0 — 2026-12-27
Grammar, parser, fail-closed validator, narrator, one-token codes,
locked ultimate bars.
