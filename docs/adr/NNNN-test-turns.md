---
status: proposed
date: 2026-12-27
tags: [gate, landing, tests]
supersedes: []
superseded_by: []
paths: [scripts/gate-slots.mjs, scripts/gate.mjs, scripts/limited-run.mjs, scripts/sync.mjs, scripts/integrate.mjs, scripts/test-ledger.mjs, scripts/select-tests.mjs]
---
# Big test runs take turns, and a landing goes first

We decided that one big test run at a time runs on a machine, through pilot in any repository. Big is a full suite, a
landing's tests, or a selection of more than 200 test files; a smaller selection starts at once. Among waiting runs a
landing goes first, then first come, first served.

Two gates could run at once before (process-gc spec 5), and no selection took a slot (ADR 0166 L9); this amends both. It
also amends ADR 0309, which gave each test run of a landing 30 minutes: one is now stopped after 10 minutes with no new
output, or after 90 in all.

A landing stopped at the 90 with no failed test read says nothing about the code, so an older run or CI's proof decides
the next try. One that showed a failed test, or was stopped for being quiet, stays red. This amends ADR 0309 L11 and L12.
Every selection but a slice's is written with short paths, as a merge's was (merge-rules L6), so fewer go over the limit.

**Why**: two landings on one day were stopped at 30 minutes, the second with 6,511 tests passed and none failed. Of
runs of the whole suite over 10 minutes, 28 of 67 were red beside another such run and 26 of 83 alone.

**Rejected**: every run waiting, since a replay of 662 recorded runs gave a median wait of 24 minutes and small runs
were red about as often alone (25 of 95) as beside another (27 of 97); a longer single limit, which a silent hang uses
up while others wait.

**Consequences**: a small run, and any work outside the runner, can still slow a big one. A run that hangs while still
printing holds the turn for 90 minutes. The 10, the 90 and the 200 are first values, to be set by measurement.
