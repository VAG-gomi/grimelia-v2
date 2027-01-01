# Jerusalem Phase 10 — Independent Final Examination Packet

For the independent examiner. Repository:
https://github.com/VAG-gomi/Jerusalem-language-
npm: npm install jerusalem-language

## Examine this version
Baseline JERUSALEM_BASELINE.md, specification
JERUSALEM_LANGUAGE_SPECIFICATION.md, phases PHASES_3_TO_10.md,
EXAM002.md, GATE1.md, GATE2.md, BARS.md.

## Reproduce
git clone https://github.com/VAG-gomi/Jerusalem-language-.git
cd Jerusalem-language-
node --test
node exam002.mjs
node exam-gate1-fresh.mjs
node exam-gate2.mjs
node phase7-jepa-exam.mjs
node jepa-transfer.mjs
node jepa-robustness.mjs

## Your task, examiner
Construct previously unseen programs. Break grammar without
crashing. Compare interpreter, JS and C. Bypass HOLD by
unfamiliar names, imports, delegation. Tamper proof.
Test JEPA on your own held-out lines.
Report INPUT -> EXPECTED -> ACTUAL -> PASS/FAIL per finding.

## Claims we make, judge them
Tests 86/86. Gate 1 paraphrase 1000/1000 invalid 0/600.
Gate 2 ratio 0.50 calibration. JEPA ranking 90.2% held-out,
transfer 80% unseen domains, robustness 89.2% noisy.
Library 20 std modules. Gates 1-4 NOT passed.
IMPLEMENTED != TESTED != VERIFIED != PROVEN.

## Claims we do not make
Not AGI. Not Z tier yet. Not fully independent.
Not big global language yet. Jerusalem model does not exist.
