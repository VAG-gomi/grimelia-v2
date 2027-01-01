# Five works (Eve route) — 2026-12-28
1. Level 1 app: examples/level1/shop-assistant.jerusalem — order total, HOLD delete/spend/send, proof. PASS bounded; daily outside use not yet.
2. Safety truth: no ASL -> REPAIR; bad VERIFY -> FAIL; good -> DONE proof. Unknown head -> REPAIR.
3. Scale: session 1000 tasks, 1000 DONE, 239ms local, header 6 tokens once.
4. Concurrency: 100 parallel runtimes, 100 DONE, 100 unique proofs, 6ms local. No shared-state guarantee claimed.
5. Ecosystem ruling: npm is registry, semver, signed packages stay; no second registry until outside users ask.
Honest scores unchanged where evidence unchanged: production users still UNKNOWN.
