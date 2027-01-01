# JERUSALEM-EXAM-002 — Adversarial and Semantic Examination

Run: `node exam002.mjs` and `node --test test/exam002.test.mjs`

External examination findings fixed 2026-12-27:
A duplicate ELSE refused. B imports declaration-only.
C HOLD synonyms expanded plus capability detention.
D DELEGATE requires VERIFY. Docs synchronized.

Self-hunt results 2026-12-27:
- Grammar fuzz 2,000 mutations: 85 pass, 1,915 repair, 0 crashes
- HOLD attacks 24 names: 0 bypass
- Interpreter vs JS codegen differential 200 random programs: 0 mismatch
- Proof tamper detected; verify-failure trace still valid proof of failure

Passing establishes these behaviours worked. It does not establish
the entire language is correct. Gates 1-4 still unpassed.
