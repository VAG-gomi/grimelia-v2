# Jerusalem Baseline — Phase 1 Freeze

Frozen 2026-12-27, examination mode. Evidence before completion claims.
IMPLEMENTED != TESTED != VERIFIED != PROVEN.

## Identity
- Repository: github.com/VAG-gomi/Jerusalem-language-
- Baseline commit: cc9835aae0d7334fb0a866dbdd5e2a411aa8ca8d (EXAM-002)
- Release: v0.31.0 (commit 0fe4b62), MIT license
- Environment: Node v24.22.1 local, Node 20 CI ubuntu-latest
- CI: test workflow green, run duration ~11-32s
- Tests: 86/86 pass (node --test)

## Claimed capabilities, with evidence level
| Capability | Level |
|---|---|
| Grammar/parser/validator fail-closed | TESTED |
| Interpreter programming core | TESTED |
| JS codegen identical | TESTED differential fuzz |
| C codegen integer subset identical | TESTED native |
| Detention HOLD synonyms+capability | TESTED exam002 |
| Declaration-only imports | TESTED exam002 |
| Signed proof Ed25519, binary face | TESTED |
| Miniature JEPA ranking 90.2% real traces | TESTED held-out synthetic |
| Self-hosting subset native binaries | TESTED subset only |
| Gates 1-4 | NOT PASSED, harnesses calibrated |
| Big global language, Z tier, AGI-like | NOT CLAIMED |

## Examination roadmap
Phase 1 baseline (this file). Phase 2 specification.
Phase 3 parser/validator adversarial. Phase 4 interpreter semantics.
Phase 5 differential engines. Phase 6 security/agent controls.
Phase 7 JEPA separate evidence. Phase 8 packages/self-hosting.
Phase 9 repair with regression tests. Phase 10 independent final exam.

## Known defects repaired before freeze
Duplicate ELSE, import side effects, lexical HOLD, DELEGATE verify.
Regression: test/exam002.test.mjs. Self-hunt: exam002.mjs.
