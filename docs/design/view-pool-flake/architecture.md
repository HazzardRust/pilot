# view-pool-flake: the hung-worker test stops failing under a loaded suite

Ticket `itm_0385640d8802` · base `hazzardrust-pilot` (e974b0a5) · audit row F4 · ADR none (test-only, no structural decision)

## Overview

- **What changes**: The hung-worker test stops sharing its tight 200 ms limit with the follow-up build that runs after the hang. That follow-up build gets a normal limit, and one new check takes over the coverage the shared limit used to give by chance.
- **Why**: The deck's test suite failed about 1 run in 2 when the machine was busy, because a freshly started worker could not answer within 200 ms.
- **What you'll notice**: A full test run no longer goes red on this file when the machine is loaded. The deck itself behaves the same.
- **Can it be undone**: Two-way door; one test file changes, and the deck's own code does not.

## 1. Problem

The audit's two `npm test` runs (report 2026-12-02T19-18-04, F4): run 1 green (450 ms), run 2 red (438 ms) with
`the view worker stopped (no answer in 200 ms)` at `Timeout.hung (deck/view-pool.mjs:86)`. `timedRejection` does
not handle that rejection, so it comes from the second build (test:66), on a fresh worker, still under
`timeoutMs: 200` (test:58).

## 2. Spec

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | The recovery build after the hung job is not bound by the 200 ms meant for the hung job. | The recovery build runs on a pool with the default 10 s timeout and answers `screen: 'home'`; `grep -n "timeoutMs: 200"` in the test hits only the hung job's pool. |
| 2 | The hung job is still cut off between 190 ms and 1 s on a 200 ms pool. | test:58 `timeoutMs: 200` and test:64 do not change (`git diff` shows no edit to either). |
| 3 | *added* The worker the timeout dropped exits late, and its exit never fails the job of the worker that replaced it. | New test: on the 200 ms hang pool, a second `hang` job rejects with `no answer in 200 ms`, 0 times with `exit code`. It goes red with line 51's guard removed and green with it restored. |
| 4 | practitioner: flake triage (reproduce the red under induced load before you call it fixed). The file is green under load. | 8 concurrent `node --test deck/test/view-pool-failure.test.mjs`, 3 rounds: before the fix, at least 1 of 24 fails (or the count is recorded as not reproduced); after, 0 of 24. Two full `npm test` runs with this file green. |

Line 3 was added by the pilot (build-now): taking the recovery build off the shared pool removes the only
incidental cover of `view-pool.mjs:51`. Line 4 is *assumed*: it sharpens the draft's line 3 with a load bar.
The draft's "two npm test runs" stays in line 4.
This line cannot mean, here: changing ADR 0238 L7's 10 s timeout, or the hang fixture's loop.

## 3. Findings

- `deck/view-pool.mjs:35-96`: there is one `timeoutMs` per pool. `watch()` arms it at dispatch (`:95`), so a fresh worker's
  boot and module load count against the first job's budget. The comment at `:42` says "from when the worker could
  start it", which describes this only loosely.
- `:85-88` `hung`: `fail(stuck)` nulls `worker` and rejects the pending jobs. Then `terminate()` runs, and its `exit`
  event comes later, into `fail(started)`, where the guard at `:51` (`worker !== gone`) drops it.
- `deck/test/fixtures/view-worker-hang.mjs`: an `id: 'hang'` job loops forever. Any other job goes to the real
  `view-worker.mjs`.
- Test 1 (`:40-51`, the exit entry) already covers recovery on a fresh worker after `fail()`. The worker has exited before the
  next job, so the guard at `:51` is never exercised there.
- The CI gate-wait flake (`hooks/test/inbox.test.js:1439`, run 47000226675, a Stop-hook hold over a child process and a
  deck) does not touch the view pool and has a different cause. It is left out.

### Seams

| Seam | Interface | Folded | Category |
| --- | --- | --- | --- |
| view pool | `createViewPool({ entry, timeoutMs }) -> { build(asked, roster), close() }`; `ViewUnavailable` | nothing; the deletion test keeps it (L7's recovery would reappear in `viewReply`) | in-process (worker_threads) |

## 4. Ubiquitous language

- **hung job**: a job whose worker gives no answer within `timeoutMs`. The pool drops the worker and terminates it.
- **recovery build**: the first job after a drop. It runs on a fresh worker, cold.
- **late exit**: the dropped worker's `exit` event, which arrives after the drop.

## 5. Locked decisions

- **L1** No production change. `view-pool.mjs` and the fixtures stay as they are. Rejected: a per-job timeout option (a test-only seam
  in production).

## 6. Assumed decisions

- **A1** *assumed*. The fix is in the test. Default: the recovery build uses its own pool on `HANG_ENTRY` with the default
  timeout, and line 3 adds an assertion for the guard. Tradeoff: the recovery build no longer runs on the same pool as the hang,
  so the guard at `:51` is held only by the new test. Rejected: change `view-pool.mjs` so a fresh worker's clock starts when
  the worker is ready. That needs a ready message from `view-worker.mjs`, a separate boot bound so a worker that never
  starts still fails, and an ADR 0238 L7 amendment. Production would change to fix a test's timing.
  Verdict: stands — the ticket is a test flake; a ready-message protocol change touches ADR 0238 L7 and the pool every deck view runs on
- **A2** *assumed*. Spec line 4's load bar: 8 concurrent copies of the file, 3 rounds. Tradeoff: the bar is set for this machine;
  CI's windows-latest is not measured.
  Verdict: stands — a red-under-load reproduction first makes the 0 of 24 bar mean something; two npm test runs keep the ticket's own line

## 7. Out of scope

The gate-wait flake (`inbox.test.js:1439`), the rune-deck 5 s test, and any change to L7's timeout.

## 8. Slices

Width 1; longest stem 1

| Slice | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- |
| S1 The hung-worker test holds under load | 1, 2, 3, 4 | `deck/test/view-pool-failure.test.mjs` | – | `pilot:typescript-reviewer` | [S1](slices/S1.md) |

red team: I walked S1's behaviour 3 against `view-pool.mjs:43-96`. The second `hang` job's timer is armed at dispatch (`:95`)
and is not affected by boot, so its 200 ms cut is deterministic. With the guard removed, `fail(A)` rejects job 2 with
`exit code 1` before 200 ms on any machine where `terminate()` completes in under 200 ms. Under extreme load the late exit
can arrive after job 2's cut. The test then passes without testing the guard, but it never goes red because of load. I
also attacked the `close()` path: after the second hang, the pool's worker is null, so `close()` is a no-op and the
terminated workers leave no handle (`watch` unrefs). None found beyond this.

## 9. Acceptance evidence

1. The test file diff: test:58 and test:64 are untouched, the recovery build is on its own pool, and there is a new late-exit test.
2. With the guard removed, the late-exit test is red; with it restored, it is green.
3. 0 of 24 failures across the concurrent rounds; two `npm test` runs with the file green.

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1, 2, 3, 4 |
| view-pool-flake | planned | feat/view-pool-flake | – | – | S1 | 1-4 |
