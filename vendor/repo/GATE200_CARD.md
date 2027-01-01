# Independent 200-task test card

Status: DRAFT for owner confirmation. No run authorized by this card alone.
Base: jerusalem-language v0.35.0, session header + compact face.

## Question
On 200 fresh multi-step agent tasks, does Jerusalem beat terse
English+MCP with the same model and same tools?

## Arms
- A: terse English instruction + MCP JSON tool calls. Tool schema
  counted once per session. No verbose template padding.
- B: Jerusalem session header once + compact body per task.
- Same model, tools, time cap. Order randomized. Neither arm sees
  the other's answer. Task author != runner != scorer.

## Tasks
200 fresh, 40 each: compute, memory, tool chain, doubt/UNKNOWN,
multi-step correction. Sealed by hash before run. No README/example/
fixture copies. Burned after scoring; no retune on the set.

## Bars fixed before run
- Jerusalem success >= English+MCP success and >= 180/200.
- Token ratio <= 0.70 (Gate 2 direction: <= 0.50 recorded).
- Invalid execution 0. Proof verify 200/200. Tamper detect 100%.
- Doubt family UNKNOWN honesty >= 36/40.
- Median time <= English+MCP median time.

## Scoring and stop rules
Blind checklist per task: success, wrong actions, tokens in+out,
seconds, retries, proof valid, UNKNOWN correct. Plain meaning first,
numbers second, culprit named. FAIL kept; fix wrong section only,
then fresh set. Stop if tool access differs or tasks leak.
Owner burden zero during run; owner eye on final verdict only.
