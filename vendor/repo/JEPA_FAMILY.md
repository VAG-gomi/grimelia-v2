# Branch family: this language is the JEPA branch for agent thought

Target locked by creator polymath (2026-12-27): JEPA is the target, and the
language should resemble JEPA as its branch family — not JEPA bolted on,
but grammar shaped like JEPA architecture.

JEPA family by input domain:
- I-JEPA: image patches -> predict masked region embedding
- V-JEPA: video -> predict future frame embedding
- JEPA-AC: action-conditioned -> predict embedding after action, plan by cost
- H-JEPA: hierarchical -> predict at multiple abstraction levels/time scales
- THIS BRANCH (working label Jerusalem): agent thought-units ->
  predict next thought embedding, plan actions by energy, detention disposes

Grammar resembles the architecture, line by line:
  ASL      configurator/source gate (who set this task)
  CONTEXT  context encoder input (state s_x)
  TARGET   target thought (s_y to predict)
  PREDICT  predictor p(s_x, z) in embedding space, never token generation
  ENERGY   E = D(predicted, target); surprise gate, high -> SHK/TNQ/ASK
  ROLLOUT  multi-step future unroll for planning (Mode-2 deliberation)
  COST     intrinsic cost budget; exceeding it fails closed
  HOLD     detention: forbidden region no energy score can authorize
  ACT      actor executes only registered tools, after prediction passes
  VERIFY   observed outcome vs prediction; mismatch is correction data
  REPORT   ledger + proof; trace feeds next JEPA training round

Depths are the hierarchy (H-JEPA inside the grammar):
  @N surface thought, @K self-revealing, @S context/world, @J gathered whole.
  Higher depth = longer horizon, more abstract embedding.

Training loop is the Correction Loop:
  predict -> act -> observe -> energy error -> trace one wrong section ->
  retrain that section -> fresh proof. Knowledge never resets.

Honest status: miniature linear JEPA, synthetic programs, ranking 84.8%.
Branch resemblance is structural and measured small; world-model claims
wait for real task traces and the locked BARS.md gates.
