# Jerusalem tutorial — first hour

Jerusalem is a programming language with detention: source, doubt,
forbidden actions, verification and proof live in one grammar.

## 1. Hello, proof
ASL [creator: first program]
GOAL [say hello]
HOLD [delete, spend, send]
PRINT ["fate locked"]
REPORT [ledger, proof]

Run: node src/cli.mjs --run examples/program.jerusalem

## 2. Compute
SET, WHEN/ELSE, LOOP, FN/RETURN/END, recursion.
See examples/program.jerusalem (sum 55, fib 610).

## 3. Data
LIST/PUSH/SETAT/get/len/sum, RECORD/SETF/getf,
MODULE namespaced functions, IMPORT detention-safe files.

## 4. Standard library
IMPORT [math], IMPORT [lists], IMPORT [text] — see STDLIB.md,
examples/stdlib.jerusalem.

## 5. Packages
Signed local registry — see PACKAGES.md. A package may define,
never act.

## 6. Agents and JEPA
ACT through registered tools only, HOLD detains, VERIFY after ACT,
hash-chained signed proof. JEPA ring: CONTEXT/TARGET/PREDICT/
ENERGY/ROLLOUT/COST. Any AI model may propose; detention disposes.

## 7. Tools
formatProgram, lintProgram, createRepl. Codegen compiles the
programming core to native JS, identical to the interpreter.

Honest status: core complete, big global language in growth.
Goal and road: BIG_LANGUAGE_GOAL.md. Gates: BARS.md.

## Ecosystem
Types checkTypes, async classified tools, std web/db/ui/ml, browser/index.mjs. See FFI.md bound.

## 8. Classify your tools (breaking change)
Plain-function tools are detained by default under HOLD. Classify:
classifyTool(fn, ["compute"]) or {capabilities:["read"], run:fn}.
Canonical labels only: compute/read/write/delete/spend/send/delegate/
reveal. Empty/unknown labels detain. MCP tools declare capabilities too.

## 9. Investigator, host, browser, registry
Investigator runs seeded experiments in 13 domains and shrinks
counterexamples; UNKNOWN means searched-no-counterexample, not proof.
Host: examples/deep.mjs (auth, SQL-like DB, ML, interfaces).
Deep ML: trainDecisionTree/trainRandomForest/trainMlp +
evaluateClassifier/trainTestSplit/crossValidate (src/ml.mjs, numeric
finite features, seeded deterministic). Real app: createShopApp
(examples/real-app.mjs) wires accounts, host, DB, ML ensemble score,
detained payment, escaped dashboard.
Browser: browser/index.mjs, interpreter parity in searched space.
Registry: signed packages, untrusted remote, install verifies hash,
signature, cannot-act. Council/Runtime is external Muse tooling,
not shipped in this repo/npm.
