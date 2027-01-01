# JEPA layer — language as thought world model

Reason: the language gives JEPA what raw pixels/tokens cannot — clean,
addressable thought-units. JEPA gives the language what grammar cannot —
learned prediction of what thought comes next, and surprise when reality differs.

Mapping:
- Thought unit = one language line (root/verb + operator + depth + frame)
- Context encoder = embeds thought sequence so far (recency weighted)
- Predictor = predicts next thought embedding (never generates tokens)
- Target encoder = EMA copy, stop-gradient (actual JEPA, not a label)
- Energy = prediction distance = surprise; low = compatible, high = SHK/TNQ
- Anti-collapse = variance hinge; collapse checked in tests
- Planning = rank candidate ACT lines by energy
- Detention disposes: JEPA proposes, validator/HOLD has final word.
  A forbidden ACT can have low energy; HOLD still refuses it. Always.

Measured miniature (synthetic programs, seed fixed):
loss 0.086 -> 0.047, held-out next-thought ranking 84.8% synthetic-only, 90.2% after real-trace training (v0.23) vs 20% chance,
mean embedding std 0.133 (not collapsed). Demo: node examples/jepa-demo.mjs

Honest limits: synthetic template programs, tiny linear encoder, no physics,
no real task data yet. This proves the mechanism trains and ranks; it does
not prove world understanding. Next: train on real task traces, multi-step
rollout prediction, hierarchical depths N/K/S/J as JEPA levels.
