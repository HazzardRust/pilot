# paused-no-successor: design notes

- Loop trace from code (2026-12-13, base e43b9d72): co-pilot self-pauses (guard-advice.js:55, crew-handoff) on yellow T with unanswered blocking Q
  -> pilot.md:135 release, co-pilot, spawn -> grant closes the crew-handoff (server-tools.mjs:584) -> successor finds nothing to do, released
  -> lanesFrom successor (lanes.mjs:137) -> refusal :158 -> stop-gate.js:383 blocks -> grant again ... until yieldsDue (lanes.mjs:25) marks
  `yielding` while a grant is live; the next release runs finishYieldIn -> green+paused, which ends it.
- The deck's yield path never loops: it turns the ticket green. "paused" in #244 is the co-pilot's self-pause.
- items.mjs is at 799 lines; facades.test.mjs caps deck sources at 800.
- In-flight branches (gate-tooling, leaner-runs, code-review-overhaul, long-wait-cache) touch none of S1/S2's files (git diff --name-only vs origin/hazzardrust-pilot).
