---
status: accepted
date: 2026-12-06
tags: [pilot, start-text, crew, hand-offs, ci]
supersedes: []
superseded_by: []
paths: [docs/design/smaller-start-prompt/architecture.md, agents/pilot.md, agents/pilot-implementer.md, agents/pilot-co-pilot.md, agents/pilot-qa.md, scripts/measure-start.mjs, scripts/test/start-text.test.mjs, scripts/test/lib/pilot-prose.mjs, deck/run-times.mjs]
---
# A lean pilot start and a faster ticket tail

Every pilot session paid about 74,400 chars of our own text up front (pilot.md body, the two always-loaded rules, the agent list), and a ticket's tail after its last slice took 65 of its 95 minutes, serial behind CI waits and linear agent hand-offs (`docs/design/smaller-start-prompt/architecture.md` §1, §3).

We decided:

- **Start text** (L14, A8): ≤ 60,000 chars, measured by `node scripts/measure-start.mjs` from files and `--transcript` from a real request. Text the pilot needs at one step lives in a step skill (`skills/pilot-<step>/SKILL.md`, `disable-model-invocation: true`) read by path at that step (L4); each part has a start pin in `start-text.test.mjs` at its measured size plus 3%. Tests read pilot text through `pilot-prose` so a move edits no pin (L5).
- **Descriptions and rules** (L3, L7): agent descriptions carry routing text only, ≤ 350 chars; the always-loaded rules keep only their own law, ≤ 9,000 chars.
- **Tail** (L12, spec 8, 9): the principles review and QA are spawned at the last integrate, with no wait on its CI; QA, the branch's writer, makes the review's kept fixes, so no fix-round implementer is spawned.
- **CI** (spec 17-21): one skill, `pilot-ci`, states when CI runs and which steps wait on it; no CI on a draft PR into `feat/**`; one blocking CI wait per landing, QA's before gate2.
- **Run record** (L9): the deck stamps gate times and the spawner sends agent times.
- **Analyst triggers** (L13, A6): the opportunity analyst takes an idea whose deliverable is not named, beside a `case:`, at most once per chat thread and three times per seven days.

**Hand-offs** (L8, spec 11), each linear chain merged or kept with its reason:

| Chain | Decision | Why |
| --- | --- | --- |
| implementer → fact-sheet | merged | Haiku sweep the implementer re-reads line by line anyway; `agents/pilot-fact-sheet.md` is deleted and the implementer reads its slice's named paths itself |
| step 7 `pilot evidence` → fundamentalist → evidence runner | merged into the runner | two paths fill one table |
| fundamentalist → fix-round implementer → QA | merged into QA | spec 9 |
| pilot → architect, co-pilot, teacher, auditor | kept | background; the pilot stays free for the user |
| implementer/QA → language reviewer; → fundamentalist | kept | fresh context that is not the author |
| problem analyst → opportunity analyst | kept | the pilot checks the `case:` numbers between |
| gate2 press → lander | kept | after the gate, off the path to gate2 |

Rejected: leaving the rules whole; listed step skills (they grow every crew listing); 48k and 40k start targets; a trial merge at push for an earlier review; the lander only on conflict (adds pilot.md text for prune and report).

**Consequences**: a step's text costs a Read when the step comes rather than every session; a pin goes red on regrowth past about 1.5k; the implementer pays its own first read of the slice's paths, which the next runs' usage share measures. Every change is prompt text, a test or a deck field, so a revert undoes it.
