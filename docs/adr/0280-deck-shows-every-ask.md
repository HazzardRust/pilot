---
status: proposed
date: 2026-12-13
tags: [deck, qa, walkthrough, deck-shows-every-ask]
supersedes: []
superseded_by: []
paths: [agents/pilot-qa.md, skills/pilot-concluding/SKILL.md, scripts/test/pilot-agents.test.mjs, docs/design/deck-shows-every-ask/architecture.md]
---
# A QA walkthrough is an overview, and its steps come in batches

A QA walkthrough posted its whole step list at once under a body of what was built and the tip, so the user met a
wall of steps before knowing what they were about to do (#254). The checks table that once filled the body has moved
to the feature PR, so the reason ADR 0090's L1 put the walkthrough's detail above its body is gone. We decided that the
body is an overview of the stages the user will do, and that QA hands the steps over a few at a time as replies.

## Decision

- **L2** The walkthrough keeps `screens` as the full step list, with the look rule (ADR 0090: no command in a step)
  and the 10-line body cap of `deck/walkthrough-shape.mjs` unchanged. The body is the overview: one line per stage, in
  order, at most six; then one line on what was built and the tip; then one line saying the checks table is on the
  feature PR. It carries no evidence. Rejected: dropping `screens`, which would lose the deck's command check.
- **A1** QA sends the batches as replies: straight after posting, one `deck_reply` on the walkthrough with the first
  at most three steps from `screens`, numbered, each `where → what good looks like`, ending `reply done`; each `done`
  brings the next batch, in order, until the steps run out. The user chose this on itm_16b80d4dfe42. Rejected: the
  deck revealing `screens` three at a time on a Done press, which a test could pin but which is not an agent's message.
- This supersedes ADR 0090's L1 detail-first order for QA walkthroughs: the overview leads, and the full step list
  sits under it, collapsed.

## Consequences

- The batches are enforced by prompt text only (`agents/pilot-qa.md` § The procedure, pinned by
  `scripts/test/pilot-agents.test.mjs`), so whether QA follows it shows only in a live run; this feature's own QA
  walkthrough is the first.
- Each batch costs QA a turn, woken by the user's `done`.
- The procedure's new lines raise QA's own-share pin in `scripts/test/qa-preview.test.mjs` by about 42 tokens, part
  paid by three sentences of the procedure said shorter.

Recorded in `docs/design/deck-shows-every-ask/architecture.md` (§2 spec 1, 2; §5 L2; §6 A1).
