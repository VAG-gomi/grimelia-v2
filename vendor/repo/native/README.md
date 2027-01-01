# native/ — Jerusalem native runtime (v0.48)

`jerusalem.c`: single-file C interpreter, own executable, no
Node at run time. Mirrors the JS reference runtime semantics
including HOLD detention and the SHA-256 proof chain (proof
values match JS for the same program).

Build: `sh native/build.sh` or
`cc -O2 -std=c11 -o jerusalem-native native/jerusalem.c -lm`

Standalone program binaries (embedded source + imports) are
built by `jerusalem --native-full <file> -o <binary>` /
`buildNativeProgram` in `src/native.mjs`. Full guide and honest
bounds: ../NATIVE.md.
