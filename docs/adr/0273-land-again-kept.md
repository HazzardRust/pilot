---
status: proposed
date: 2026-12-05
tags: [land, ci, checks, resume, ci-gate, land-again-kept]
supersedes: []
superseded_by: []
paths: [scripts/checks.mjs, scripts/land.mjs, scripts/sync.mjs, docs/design/land-again-kept/architecture.md]
---
# A record-only tip lands on its checked commit's green, and Land again keeps the resolution

ADR 0201 L5 has land read the checks of HEAD after `catchUp` and before `commitRecords`, so a run.json-only commit
takes its parent's checks. That holds on a first attempt only: once an attempt has pushed its record commit, the next
attempt reads that commit as HEAD, and it has no checks, since GitHub starts no `pull_request` workflow while a PR
conflicts. On blocking-bar one landing took 4 attempts and three Gate runs started by hand. We decided that a tip
reading `none` lands on the green of its nearest checked first-parent ancestor C when every commit past C touches this
run's run record alone, and that this amends ADR 0201 L5.

## Decision

- **L2** **Record-only** is a tree diff, never authorship: C is an ancestor of the tip, and
  `git diff --no-renames --name-only -z C tip` names exactly `docs/design/<slug>/run.json`, the slug from
  `feat/<slug>`, a 100644 blob at the tip (`runRecordOnly` in `scripts/checks.mjs`). `--no-renames`, so a file moved
  into the record still names its old path. *Amended 2026-12-26 (landing-fixes S7):* `--name-status`, not
  `--name-only`: land's git trims its answer, so a first path of the record behind a space read as the record itself;
  and `--no-relative`, with `--full-tree` on the blob's read, so `diff.relative` hides no path from a subdirectory.
- **L3** C stands in only when the tip reads `none` with CI configured (`checkedTip`); C is the nearest first-parent
  ancestor with any check run, read within 20, and C must pass `checksGate`. The check line names both:
  `checks green at <c7> (run record to <t7>)`. ADR 0201 L11 holds: nothing here passes a red run.
  *Amended 2026-12-26 (landing-fixes spec 14):* C stands in for a `pending` tip too, by the same walk and the same
  record-only rule, so a landing that pushed only its run record does not wait for the host to repeat C's checks.
  Every check still pending at the tip must, by its name, have passed at C and not been skipped there: a check C lacks
  or skipped never finished there, so it is waited for. A pending tip that C does not stand in for refuses with its
  own pending line. The `none` rule is unchanged.
- **L4** A kept resolution is re-parented onto the feature's new tip, its tree with the run record from that tip,
  parents `(resolution^1, tip)`, so the feat tip is an ancestor of pilot and the PR reads merged.
- **L5** `resume` stays generic: its `stale` predicate is optional, and `sync` passes none.
- **L6** The run record in the re-parented tree is the feature tip's, the generated side.
- **L7** `provenTree` reads C too, so the cheap-suite selection runs since C's proved tree.

## Still refused

Each a row of `scripts/test/land-checks-record.test.mjs`, over a scratch repository's real git:

1. any other path past C;
2. the record as a symlink (120000);
3. the record executable (100755);
4. a submodule at the record's path (160000);
5. a rename from another path into the record;
6. another slug's run.json;
7. a red tip;
8. a pending tip, unless it is record-only past a green C that finished every check the tip still waits for (amended
   2026-12-26, landing-fixes spec 14);
9. C red;
10. C pending;
11. C none: no first-parent ancestor within 20 has a check run;
12. a path that is the record behind a space (added 2026-12-26, landing-fixes S7).

An unread tip refuses as before, and so does any git read that fails.

## What a crafted commit can still carry (L9)

Arbitrary bytes in this run's own run.json, past a green C, land without CI reading them. They are data, read by
`recordBase` and `chainGuard` in land and by the deck, never by CI or the suite, and record commits already landed
unchecked under ADR 0201 L5. They are still control input: a crafted `base` steers whether the landing is legacy
(and so whether the number is pushed onto feat and the release PR kept) and what the chain guard compares, within the
values `RUN_BASE` admits; a value it refuses, or JSON that does not parse, stops the landing. Nothing else rides: no
other path, mode or slug.

## Alternatives rejected

- An authorship or committer check: the git author is free text, and a push to feat can already push code (L2).
- The `RECORDS` glob of `scripts/test-ledger.mjs`: another slug's record or `principles.md` would ride (L2).
- Always reading C: a red tip would be ignored (L3).
- Landing the resolution with its stale second parent: the PR never reads merged (L4).
- `git rerere` replay: loses the lander's non-conflict edits and still re-merges (L4).

## Consequences

- One `Land again` after a conflict lands, with no "checks none" refusal and no Gate run started by hand.
- A tip with none whose commits past C touch anything but this run's record is refused as before.
