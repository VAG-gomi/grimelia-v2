# Gate 1 exam harness

Run: node exam-gate1.mjs

Calibration run (2026-12-27, generated template tasks, seeded):
  tasks 1000, domains 20
  valid 1000 (100%), round-trip 1000 (100%, bar >=98%)
  deterministic proof 1000 (100%, bar 100%), done 1000 (100%)
  invalid executed 0/800 template exam (bar 0); fresh paraphrase exam 0/600 below
  native codegen speed: loop 41x, fib 64x vs interpreter (bar >=10x)

HONEST LABEL: harness calibrated, Gate 1 NOT passed.
Pass requires 1,000 fresh unseen human tasks, paraphrases included,
judged by this same harness with tasks the builder did not generate.

Fresh-style paraphrase exam (exam-gate1-fresh.mjs, 2026-12-27):
1,000 tasks, 20 domains, paraphrased wordings, mixed agent and
programming tasks. Valid/round-trip/deterministic/done 1000/1000,
invalid executed 0/600. Builder-generated paraphrases are harder
than templates but still not independent human tasks.
Gate 1 remains NOT passed until independent examiner tasks.
