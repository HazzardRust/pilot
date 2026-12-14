---
name: pilot-concluding
description: The pilot's concluding steps, 7 to 9 (the principles review and fix round, feature QA, Gate 2 and the landing). A step skill the pilot reads by path from pilot.md once a ticket's slices are in or a gate2 line arrives, and the co-pilot from its own definition; not for any other agent.
disable-model-invocation: true
metadata:
  origin: hazzard
---

### 7. Feature-level principles review and fix round, once, AFK

The moment the last slice is integrated, spawn one `pilot-fundamentalist` on
the whole feature, in the same message as step 8's QA, waiting on nothing
first: the feature PR number, `feat/<slug>` against its base as the diff, the
artefact's path and every slice file's path, the test command, and the
small-diff limit. Its evidence runner measures the rest.

In the same message spawn one `pilot:bug-finder` on `feat/<slug>` against its
base, briefed as a slice reviewer is: the diff, the worktree, the artefact's
spec. Each CRITICAL or HIGH row it returns is checked by one validator before
you judge it: a `pilot:bug-finder` child briefed with that row as data to check
and the contract's `Verify` section, at most 3; a row is dropped only on `Refuted:
<why>`, and any other answer keeps it. Its kept rows join `findings` with
`source` `reviewer` and go to QA in the same `findings:` message, with one
`Review:` row per sweep spawn (the bug finder and each validator) for QA's
`fix(<slug>): feature review` commit.

On the report, `deck_status` sends `principles` `{ran: true, at: <sha
reviewed>, report}` verbatim, or `{ran: false, why}`. Check each
finding against the diff, drop what does not hold with the reason, weigh the
rest. Each drop or simplify row is one `findings`
`{source, decision: kept|dropped, what: '<id> <verdict> — <what|reason>'}`,
`source` fundamentalist|qa|security|reviewer|user; a needed row gets none.
After the fixes a kept one gains `fixed: <sha>` or `notFixed: <why>`.
A `consider` row is not
triaged away: spawn `pilot:security-reviewer` on its files and weigh its
findings with the rest — a finding is worth
fixing when its stated consequence (change amplification, cognitive load,
unknown unknowns, or an assertion the tests are missing) outweighs the diff
it costs, and a removal at equal consequence beats an addition. A finding
whose fix would exceed the small-diff limit becomes an added slice within
its rails: its own branch and reviewer; its own spec line, marked added; moves
no locked decision; within the per-slice diff limit; recorded in the status
table as added; the Gate 2 walkthrough names it as built. Any kept finding
that moves a decision (drops or simplifies an `L<n>`, overturns an `A<n>`)
is a question for the user whatever its cost,
never dropped for moving one, and the run does not wait on it; the user's answer, once QA is the branch's writer, goes to QA as a user find. Send QA,
already on `feat/<slug>`, the kept rows with `SendMessage` as
`findings: <kept rows>`, or `findings: none`: from then it is the branch's
only writer, fixes each with one fresh-context reviewer, and answers
`fixed <sha7>`; a fix it stops on past 150 changed lines or a third file
becomes an added slice, as above. Verify the fixes against the diff before
Gate 2: the user signs the fixed feature.

### 8. Feature QA and the user's procedure, AFK to start

Spawn one `pilot-qa` agent on the feature PR
the moment the last slice is integrated. The brief carries the feature PR
number and `feat/<slug>`, the artefact's spec with each behaviour's evidence,
the slice files' paths, the environment decision from step 3, where the
environment file and any seed scaffolding live, any seed data and logins that
already exist, every surface the feature changed, the commit trailer, and the
standing instruction that it is read-only until the pilot sends step 7's
`findings:`.

Until then it reports what it finds, and a bug in those reports is
the pilot's to judge with step 7's findings: a kept one goes back in
`findings:`, or as a hand-back once QA is the writer. Once its fixes are
pushed it re-probes what they touched and, unless the plan has
`surface: false`, posts the **procedure** (kind `walkthrough`),
a look for taste at what QA left running, GUI first, then plot, CLI, binary,
notebook: its body an overview of the stages, then at once a reply with the first
at most three steps, and the next batch on each `done`; else its checks table rides in the gate2. From then on it reads the user's replies
on that thread itself, tells the pilot what came back, and is `feat/<slug>`'s
only writer for the fixes they turn up. From `need` it carries concluding to the press.

**Look notes**: one agent per surface's batch; you hold the walkthrough.

### 9. Gate 2 and ready

**Gate 2** is the user signing off the feature, asked
as a thread of kind `gate2` with `ticket`, `pr`, `sha` and `walkthrough`
(the signed one's id, if any), posted by QA once the procedure is clean or on its evidence if it posted none. You post one only if QA posts no gate2: the short path, or a hand-back naming no gate2, walkthrough or question,
running `pilot integrate --trial` in the feat worktree, its `sha` the one it prints;
a short-path one has a `Verdict:` line per slice, a `Gate:` line, and on `surface: true` the walkthrough you post
from the implementer's live check.
Sign off on its walkthrough is not the feature's Gate 2; QA closes that thread and
edits its QA comment. On QA's `signed <id>`, or your own gate2's press, the deck lands it and
the press frees the lane: its line wakes you with what the deck took in place, and you run no `pilot landing`.
On `landed` its `report due` line asks for your `Findings:` (Ending a run).
A `NOT landed: built on feat/<N>` waits for N's lander while N's gate2 is pressed; for a dropped N it is an added slice reverting N's commits on `feat/<slug>`, `deck_status` `base: pilot` alone (the deck retargets the PR), then a fresh gate2; a moved N is a plain `git merge`.
Every press, a clean one too, and every `NOT landed` but that get one `pilot-lander` whose brief is the gate2 id: it resolves
with `resolving-merge-conflicts`, says `Land again` and the deck lands, then prunes and hands you one line; its
trade-off is one question from you. A `lander due` line asks for that spawn; with no room in `pilot budget`, spawn
it, as that line names it, as soon as a slot frees. At your hand-off spawn none: it queues, and the next session's first
prompt names it, a gate2 landed clean meanwhile too, which still owes its clean tail. When a lander hands back, read the deck for a gate2 pressed while it worked.
