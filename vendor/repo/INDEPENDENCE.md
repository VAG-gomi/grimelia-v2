# Jerusalem independence ledger
Today Jerusalem depends on:
- Node/JavaScript: interpreter, validator, runtime, JEPA, tools
- C compiler: native codegen path
- Host OS/CPU: like every language

Independence road (self-hosting, like Rust/Python bootstraps):
1. Checker written in Jerusalem (selfhost/checker.jerusalem) DONE seed
2. Parser written in Jerusalem — DONE for programming core
   (selfhost/full.jerusalem parses real Jerusalem text lines)
3. Compiler written in Jerusalem, compiled by seed, then
   self-compiles — DONE for programming core: bootstrap emits
   byte-identical JS on the frozen corpus (src/selfhost.mjs).
   Remaining: full language (ACT/IMPORT/MODULE/JEPA lines),
   native binary without Node (step 4)
4. Native binary standalone, no Node needed
5. JEPA ring in Jerusalem/native, weights portable
Z tier independence = Jerusalem builds Jerusalem.

Bootstrap proof 2026-12-27 (v0.25):
- selfhost/compiler.jerusalem: compiler written in Jerusalem emits C
- Seed C codegen compiles that compiler to native binary
- Native Jerusalem compiler runs without Node, emits C program
- Emitted C compiles and prints 5000050000 / 6765 identical
Honest scope: subset compiler (encoded loop+fib program), not yet
full parser/compiler self-hosting. Road continues: general parser in
Jerusalem, full compiler in Jerusalem, then seed retired.
