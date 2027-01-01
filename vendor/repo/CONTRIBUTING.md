# Contributing to Jerusalem

Proof over claim. Achieve first, claim after.

1. Run tests first: `node --test` must pass 77/77 or better.
2. Every fast path must produce identical results to the reference
   interpreter, verified by tests or differential fuzz.
3. Benchmarks use real measured numbers; label estimates.
4. Detention law is not negotiable: invalid programs execute nothing,
   external text cannot command ACT/DELEGATE, imported and packaged
   code may define but never act.
5. Keep the best previous version intact. A regression is reported
   as a regression.
6. One fix at a time, fresh proof after each fix (Correction Loop).

Open an issue with the program, expected result, and actual result.
