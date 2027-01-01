# Jerusalem Examination Phases 3-10 — Results 2026-12-27

IMPLEMENTED != TESTED != VERIFIED != PROVEN.

Phase 3 parser/validator adversarial: test/phase3-parser.test.mjs.
Empty, missing END, duplicate ELSE, bad nesting, unknown head,
SET comma form, missing args, SHK without depth, external ACT,
missing VERIFY, deep nesting 200, large input 5,000 lines.
Defect found and fixed: REPORT [no proof here] passed on word
presence. Now REPORT must carry [ledger, proof] without negation.
Regression test included.

Phase 4 interpreter semantics: test/phase4-interpreter.test.mjs.
Variables 10+20=30, reassignment, fib(15)=610, arrays, records,
division by zero FAIL, unknown variable FAIL.

Phase 5 differential engines: test/phase5-6-engines-security.test.mjs.
Interpreter, JS codegen and C native identical on loop sum 5050.
Plus exam002.mjs differential 200 random programs, 0 mismatch.

Phase 6 security: capability HOLD blocks before execution,
tool never ran. Failed VERIFY status FAIL with valid proof of
failure, never misleading success. Import declaration-only,
DELEGATE verify, proof tamper detected (exam002).

Phase 7 JEPA separate evidence: phase7-jepa-exam.mjs.
Untrained ranking vs trained ranking vs 20% chance, same held-out
set and candidates as training report. 84.8% synthetic-only,
88.8% after real traces, discrepancy explained by training data.
Transfer and robustness unproven. Synthetic accuracy is not
general intelligence.

Phase 8 packages and self-hosting: signed packages with
dependencies tested (test/pkg.test.mjs, complete-layers).
Self-hosting subset: checker 1/0 and interpreter
5000050000/6765 native without Node. Full self-compile unproven,
seed retirement remains. JS/C support still required for full
language. Claimed only as subset.

Phase 9 repair cycle: every defect above reproduced, smallest
fix, regression test, full suite rerun. Ledger in EXAM002.md.

Phase 10 independent final examination: NOT complete by us.
By definition it needs an independent examiner with unseen
programs. Prepared: baseline, specification, exam scripts,
reproduction commands. Final conclusion distinguishes
implemented, tested, verified, proven. Gates 1-4 unpassed.
