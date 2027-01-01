# Grimelia v2

Jerusalem JEPA planning AI.

Not chatbot first. It receives a goal, imagines future states, ranks safe plans, Jerusalem HOLD blocks forbidden/unsafe/uncertain plans, proof records why, narrator speaks result in English.

```text
goal -> future states -> rank safe plans -> HOLD -> proof why -> narrator
```

## Status

- Planning core, HOLD/proof/narrator: built bounded
- Phase 4 hard three-judge: 1000/1000, wrong 0, bypass 0
- Phase 5 held-out: 1000/1000, wrong 0, bypass 0
- Phase 6-9 organs: built bounded
- Phase 10 singularity loop + Verilog gate: built bounded
- CI tests: green
- Outside user / production / real ecosystem use: UNKNOWN, not claimed

## Use

```bash
git clone https://github.com/VAG-gomi/grimelia-v2.git
cd grimelia-v2
node --test rewrite/*.test.mjs
```

Give goal, state, candidate plans to the plugin guard. It returns chosen safe plan or UNKNOWN/HOLD, proof, narrator explanation.

## Layout

- `rewrite/` core runtime and tests
- `evidence/` door evidence and external tests
- `vendor/` predictor/model/gate core needed by runtime

## Bounds

Bounded build, not production, not general AI proof, not outside proof. FAIL/UNKNOWN kept in evidence.
