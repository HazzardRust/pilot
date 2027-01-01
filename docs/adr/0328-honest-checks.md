---
status: proposed
date: 2026-12-31
tags: [ci, checks, landing, gate2, lander]
supersedes: []
superseded_by: []
paths: [scripts/checks.mjs, scripts/land.mjs, scripts/self-right-land.mjs, deck/gate2-evidence.mjs, agents/pilot-lander.md]
---
# Checks that judged nothing are not green, and a resolved merge is checked before it lands

We decided that a skipped job and a cancelled job judged nothing. A commit is `green` only with at least one real
pass and no cancelled job left standing, and its line names what was skipped. With no real pass, or with a cancelled
job, it reads `none` with the names, which neither a gate2 nor a landing passes on. This amends ADR 0201 L3, under
which skipped passed and cancelled failed. The rule sits in `checksAt`, so self-right's private copy of it goes.

We also decided that when a signed feature conflicts with the pilot branch, the deck's landing puts the resolved merge
on the feature branch and stops, and lands it only once the host's checks on it are green. The merge commit has the
resolution's tree and the parents (feature tip, pilot tip). The lander still pushes nothing, so ADR 0285 stands. With no
host, no CI, or a pilot branch on another remote, the merge lands on local tests as before.

**Why**: on 30 December a commit whose three jobs were all skipped read green. The same day a merge of a signed feature
with the pilot branch failed two host checks. Local tests are the only ones a resolution met before.

**What a Sign off covers**: the signed commit and the lander's conflict edits, which the user does not see. A small
job's landing is tied to its signed commit, so it takes only the merge the landing itself carried, which it knows by
`refs/pilot/resolved/<slug>`. That check comes before the carry, so no commit past the signed one is carried and
then taken for signed.

**Rejected**: a push command for the lander, since an unattended agent would hold push rights for the same result; local
tests alone; a second Sign off on each merge; a new state word for skipped or cancelled, which every reader would have to
learn; widening ADR 0273 to `principles.md`, a rule for one remaining branch.

**Consequences**: a conflict costs one more CI run, a median of 31 minutes. A draft whose workflow skips its jobs cannot
reach a gate2 until a real run is asked for. Jobs are matched by name alone, so a pass in one workflow hides a cancelled
or skipped job of the same name in another.
