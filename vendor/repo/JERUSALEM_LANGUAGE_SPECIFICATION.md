# Jerusalem Language Specification ◆

Authoritative implemented behaviour, 2026-12-27. Intended but
unimplemented behaviour is labelled FUTURE. Do not document planned
features as existing capabilities.

## 1. Program form
One thought per line: HEAD [frame], optional operator and depth.
Bare ELSE and END allowed. Order is grammar:
ASL first, GOAL required, HOLD before ACT/DELEGATE/PREDICT,
VERIFY after last ACT/DELEGATE, REPORT with proof last, or STOP.
Duplicate ASL/GOAL/REPORT refused. Nothing follows STOP.

## 2. Heads
WWI roots: ASL JSD LSN ATH BSM MRK TNQ SHK HRB ILT BRZ HDD BAD NZR.
Operators: > activates, ! overrides, ? tests, & holds, ~ echoes.
Depths: @N surface, @K self-revealing, @S context, @J gathered.
SHK and TNQ require a depth.
Agent verbs: GOAL PLAN ACT ASK HOLD LINK VERIFY REPORT REMEMBER
DELEGATE STOP. JEPA verbs: CONTEXT TARGET PREDICT ENERGY ROLLOUT COST.
Programming: SET PRINT WHEN ELSE LOOP FN RETURN END LIST PUSH SETAT
MODULE RECORD SETF IMPORT INTERFACE.
One-token head codes start at 2000. Compact dictionary codes at 3000.

## 3. Variables and types
SET [x = expression]. Note equals sign, not comma.
Types: number, string, boolean, list, record. Dynamic typing.
Unknown variable fails. Division or modulo by zero fails.
Global SET mirrors into memory as string. Function writes are local,
reads see globals. Step cap default 1,000,000, infinite loop FAILs.

## 4. Expressions
Safe recursive-descent evaluator, no eval, no host access.
Arithmetic + - * / %, comparisons, logic && ||, string concat with +,
parentheses, function and builtin calls, dotted module calls.
Operator-looking strings ("-", "!") are strings, regression tested.

## 5. Control flow
WHEN [expr] ... ELSE ... END. Duplicate ELSE refused.
LOOP [i from a to b] inclusive. LOOP [while expr].
FN [name params] ... RETURN [expr] END. Recursion allowed,
arity checked, RETURN outside FN refused, duplicate FN refused
outside modules, same name allowed in different modules.

## 6. Data
LIST [xs = 1, 2, 3], PUSH [xs, 4], SETAT [xs, 0, 9],
get/len/sum bounds-checked. RECORD [p = name: "Aure", age: 30],
SETF [p, age, 31], getf missing field fails closed.

## 7. Modules and imports
MODULE [math] ... END, call math.square(9).
IMPORT [name] loads name.jerusalem from importDir or std/.
Declaration-only: outside FN/MODULE bodies an import may only
declare. ACT/DELEGATE/ASK in imports detained. Cycles refused.
Path cannot escape importDir.

## 8. Agent controls and detention
ASL source: creator, system, agent, external.
External source may ASK, never ACT or DELEGATE.
HOLD [delete, spend, send] detains by word, synonym and stem:
remove/unlink/rm/wipe/purge count as delete, publish/upload/share
as send, pay/transfer/wire/charge as spend, leak/disclose as reveal.
Capability detention (EXAM-003): enforcement at the execution boundary
is canonical capability, not name vocabulary. Hosts must classify tools
(classifyTool(fn,["compute"]) or {capabilities:[...],run:fn}; MCP via
mcpToolsAsRuntime capabilities map). Unclassified tools are detained by
default under HOLD. Capability labels are the closed canonical set
compute/read/write/delete/spend/send/delegate/reveal; empty, malformed,
compound, or unknown labels are not a classification and detain, so unseen synonyms/compounds cannot execute; held
capabilities detain regardless of tool name. Compound names
(send-money, sendMoney) are split as defence in depth. Only registered,
classified tools run.
Unregistered tool fails closed. Tool timeout default 5000ms.
ASK returns WAITING, nothing acts after. STOP halts.
DELEGATE result requires VERIFY, same as ACT.
Two agents: B runs under its own HOLD, A accepts only if B DONE
and B trace proof verifies.

## 9. Proof
Every executed step enters a SHA-256 hash-chained trace.
verifyTrace detects tampering. Ed25519 signed proof bundles
proof, program, status, signature, public key. Secret never in bundle.
Proof establishes this trace happened in this order under this
program. It does not establish the program was wise or the tool
told the truth. Failed execution produces a valid proof of failure,
never a misleading success proof: status is signed too.

## 10. JEPA component
Thought unit is one Jerusalem line. Context encoder embeds lines,
predictor predicts next thought embedding, EMA target encoder with
stop-gradient, variance anti-collapse, energy is prediction error.
12,888 trainable parameters. Ranking held-out 90.2% after real-trace
training, 84.8% synthetic-only, chance 20%. JEPA proposes,
detention disposes. No world-understanding claim.
JEPA verbs: CONTEXT before TARGET/PREDICT, HOLD before PREDICT,
ENERGY threshold gate, COST budget, ROLLOUT multi-step planning.
JEPA verbs fail closed without trained JEPA injected.

## 11. Execution engines
Interpreter is truth. JS codegen covers programming core, must match
interpreter identically, differential fuzz tested. C codegen covers
integer subset, native identical on tested programs. Agent lines
ACT/DELEGATE are interpreter-only. FUTURE: full-language native,
Rust core, seed retirement.

## 12. Packages
Signed packages: publish refuses acting packages, install verifies
hash and signature before writing, dependencies resolve by range,
remote registry untrusted, local verification decides.

## 13. Errors
Invalid program: verdict REPAIR with reason, executes nothing.
Runtime failure: status FAIL with reason and trace, never crash.
Error hints teach the fix. Formatter idempotent, linter warns.

## 14. Investigator, host, browser, registry
Investigator: seeded budgeted experiments over 13 domains (parity, HOLD,
proof, MCP/delegate, import, concurrency, resource, JEPA, package,
host/deep, live MCP, browser, registry); counterexamples shrunk and
re-run; verdict CONFIRMED-FINDINGS or UNKNOWN-searched-no-counterexample.
Families are human-designed; strong autonomous discovery is UNKNOWN.
Autonomous selection: investigateAutonomously chooses domain+invariant
itself per round from a coverage map of prior searched space (UCB-style
exploration, family novelty, findings exploitation); caller-supplied
domain/invariant/clue is rejected. Report carries selection log,
coverage before/after, UNKNOWN map, and evidence hash. Selection is
autonomous; invariant invention is not claimed.
Host/deep: HTTP/HTTPS host under HOLD/proof (TLS via caller-supplied
key/cert, TLSv1.2+), account sessions (scrypt passwords, short-lived
access tokens bound to session, rotating refresh tokens with reuse
detection, logout/revoke-all, optional atomic file store), auth-token
host, SQL-like file DB, UI rendering with escaping, ML
linear/logistic/classifier plus decision tree, seeded random forest,
MLP, metrics/split/cross-validation (src/ml.mjs), real-app composition
createShopApp (accounts+host+DB+ML ensemble+UI, payment detained),
INTERFACE checker. Bounds: no ACME/cert
issuance, no email reset/OAuth/MFA/rate-limit service, single-host
session store; SQL subset no JOIN/transactions; ML numeric finite in-memory small/medium models only, no GPU or
categorical encoding; app single-host with seed training data.
Browser: browser/index.mjs runs the programming core with interpreter
parity in searched space; host lines fail closed; record access is
own-property only.
Registry: remote registry is untrusted; GET-only serving, complete
packages only, symlink escape refused, fetch validates name/version,
atomic writes, overwrite requires hash+signature verification, install
re-checks hash, signature, and the cannot-act law, dependencies fetched
recursively. First fetch is gated at install.
Council/Runtime is an external Muse council used during development;
it is not shipped in this repo or the npm package.

Fate locked. No rerolls. ◆
