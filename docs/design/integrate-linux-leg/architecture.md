# integrate-linux-leg: integrate waits on the Linux leg only

## Overview

- **What changes**: after each slice is integrated, the run waits only for the Linux gate job, `pilot checks <sha7> --wait --leg ubuntu-latest`, not all three OSes. The full three-OS wait runs once, on the feature tip, before the principles review.
- **Why**: each integration waited 17-19 min for the Windows leg before the next could start. Since that wait arrived (0.9.10, 2026-11-21) the median gap between a feature's slice integrations went from 9.8-11.2 min to 23.0 min. The Linux leg takes 4-5 min.
- **What you'll notice**: slices integrate about 12 min apart instead of 23. A macOS- or Windows-only red now shows at the tip's full wait, with several slices stacked on it, instead of at the slice that caused it.
- **Can it be undone**: two-way door. One CLI flag and two prompt lines; land and integrate still read every leg.

## 1. Problem

Slices take well over an hour each and the run burns usage. The problem analyst (itm_3b13c5738c96) traced the largest cause to `agents/pilot-co-pilot.md:45-47`: after every `integrated … at <sha7>` the co-pilot waits for all three OS gate jobs before integrating the next slice. Windows takes 16-19 min, Linux 4-5. A replay of the Rune ticket with the wait on the Linux leg only ends its last integration 56 min earlier.

## 2. Spec

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | `pilot checks <ref> [--wait [<min>]] --leg <os>` reads only the `gate (<os>)` job. It prints `checks green at <sha7> on <os>` once that job passed, while other jobs are still pending, and red as soon as that job fails. Other jobs' outcomes do not count. | checks-cli test, fake host (ubuntu pass, macos and windows pending): red before the change, green after. A second fake (ubuntu fail, others pending) → exit 1 at the first read. | exit 0 after 1 host read; exit 1 after 1 read |
| 2 | After each `integrated … at <sha7>`, the co-pilot waits on `pilot checks <sha7> --wait --leg ubuntu-latest`, not on all three OSes. Red or non-green routes as `failed gate:` as today. | `agents/pilot-co-pilot.md` diff; `ci-gate-wording.test.mjs` pins `--leg ubuntu-latest` after `integrated …` | 1 leg wait per integrate |
| 3 | The full three-OS `pilot checks <tip> --wait 45` runs once on the feature tip, after the last slice and before the fundamentalist and QA. A red there stops the run until a fix slice, as a red does now. | co-pilot diff; wording test pins the full wait before the fundamentalist's spawn | 1 full wait per run |
| 4 | After bar: on the first ticket run once this release is installed, the median gap between a feature's consecutive slice integrations is 12 min or less, against 23.0 before (12-05..12-07) and 9.8-11.2 before the CI wait (11-16..11-20). *(A2 assumed: measured after release, not Gate 2 evidence)* | the gap script in `notes.md`, run on the repository after the run; command and output quoted | median ≤ 12.0 min |
| 5 | *(implied)* On the short path (`agents/pilot.md:431`), the pilot also waits on the leg after integrate. The full read stays at the gate2 and the landing. *(A3 assumed)* | `agents/pilot.md` diff; wording test pins `--leg ubuntu-latest` | 1 leg wait per integrate |
| 6 | *(implied)* A leg line is not a gate2 `checks` line. Its ` on <os>` suffix makes `parseCheckLine` return null, so a gate2 carrying a Linux-only green is refused. *practitioner: a release engineer keeps a fast-lane signal from standing in for the full matrix at the merge* | gate2-checks test: `checks green at <sha7> on ubuntu-latest` → `NOT posted` | 1 of 1 refused |
| 7 | *(implied)* `--leg` takes `[a-z0-9][a-z0-9.-]{0,39}`; anything else, or a missing value, is usage, exit 2, with no host or git call. With CI configured and no `gate (<os>)` job registered yet, the wait keeps polling, then ends non-green at its bound. | checks-cli usage table rows; a fake host answering only `rune-deck` pass → polls to the bound, exit 5 | exit 2, 0 host calls |

Cannot mean: `pilot integrate`'s own tip read (`scripts/integrate.mjs:516-535`) and `pilot land`'s `checksGate` stay all-leg. A red on any leg still refuses the next integrate and the landing (ADR 0201 L4).

## 3. Findings

- `scripts/checks.mjs:28-44` `checksAt({ host, sha })` folds every check into one **Verdict**. `checkLine` (119-122) and `parseCheckLine` (125-128, regex at 16) are the line's writer and reader.
- `scripts/checks-cli.mjs:17-34` `parse` takes `[<ref>] [--wait [<min>]]` and refuses every other flag. The wait loop (66-77) polls every 30 s while pending, or while none with CI configured.
- `deck/host-github.mjs:105` `GATE_JOB = /^gate \([^()]+\)$/`, and a cancelled run reads as `fail` (107). `.github/workflows/gate.yml` puts `ubuntu-latest` in both matrix branches, so it is the one leg every run has. `cancel-in-progress` is on for PR runs, so an intermediate tip's macOS and Windows jobs are cancelled by the next push. Only the tip has a full result, which is the sha spec 3 reads.
- `.github/workflows/ci.yml` (`Rune deck`) posts a `rune-deck` check on the same shas. A leg read ignores it; the full wait counts it.
- `scripts/integrate.mjs:511-535` reads the tip before merging and refuses only red. Pending passes, so a leg-green tip with Windows pending integrates the next slice.
- `deck/gate2-checks.mjs:38` parses the gate2's `checks` field with `parseCheckLine`. The line is QA's word, and land re-reads it (A5 of ci-gate).
- `scripts/test/ci-gate-wording.test.mjs:13` `CHECKS_WAIT` requires `--wait` right before the closing backtick. `--wait --leg ubuntu-latest` and `--wait 45` both break it. S2 owns the test.
- `scripts/test/measure-prompt.test.mjs:108` pins the pilot's own share (12805.75). The co-pilot has no pin.
- Base `feat/handoff-trace` at cdd453a is red on all three legs from `scripts/test/glossary.test.mjs:63` (`119 !== 115`, reproduced locally). See A1.

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Checks | `checksAt({ host, sha, leg? })`, `checkLine(verdict)`, `parseCheckLine(line)` | the leg filter on `gate (<leg>)` names, and the ` on <leg>` suffix | in-process (host injected) |
| checks CLI | `main(argv, { host, git, sleep, now })` | `--leg` parsing and validation, the leg passed to every poll | in-process (fake host, git, clock) |
| crew prose | `agents/pilot-co-pilot.md`, `agents/pilot.md` as read by `ci-gate-wording.test.mjs` | the leg wait and the one full wait | local-substitutable (file read) |

Deletion test: filtering in the CLI alone would leave `checkLine` unaware of the leg, so the line could not mark itself, and spec 6 would need a change in gate2. The filter goes in `checksAt`. No shallow module is touched, so there is no fold slice.

## 4. Ubiquitous language

- **leg**: one OS's `gate (<os>)` job on a commit.
- **leg wait**: `pilot checks <sha7> --wait --leg ubuntu-latest` after an integrate.
- **full wait**: `pilot checks <tip> --wait 45` over every check, once per run before the fundamentalist.
- **leg line**: `checks <state> at <sha7> on <os>[: names]`, which is not a **Check line** a gate2 accepts.

## 5. Locked decisions

- **L1** The leg filter lives in `checksAt` as an optional `leg`, so the verdict and its line carry it. Rejected: filtering in the CLI only, because the line would look like a full green.
- **L2** The leg line reads `… at <sha7> on <os>`, outside `parseCheckLine`'s grammar, so gate2 refuses it with no gate2 change. Rejected: a gate2 rule naming legs, which is more code for the same refusal.
- **L3** The leg is `ubuntu-latest`. It is the one leg in both matrix branches of `gate.yml`, and the fastest at 4-5 min. Rejected: the slowest leg, which saves nothing.
- **L4** The full wait is `--wait 45` (gate.yml's `timeout-minutes`) and runs once, beside the base check before the fundamentalist. A bare `--wait` stops at 20 min, under Windows' 16-19 min plus queue. Rejected: a full wait per integrate, which is today's cost.
- **L5** Integrate's tip read and land's gate stay all-leg. A platform-only red that finishes before the next integrate still refuses it. Rejected: leg-aware integrate, which would weaken M1, *a red never lands*.
- **L6** One ADR, `docs/adr/0267-integrate-linux-leg.md`, amends ADR 0201 L10 (the co-pilot's wait).
- **L7** Grilling depth is "forks": only decisions whose paths fork the deliverable are posted (itm_9cd068fc5f9d, user's choice).
- QA environment *(assumed, no fork, not posted)*: the repository's own test run, plus a live GitHub sha for the leg read (S1 behaviour 7, §9 item 1).

## 6. Assumed decisions

- **A1** Base: `pilot base`'s `feat/handoff-trace` (cdd453a). Tradeoff: its tip is red (glossary pin), and integrate refuses slices on a red tip, so the run stalls until handoff-trace is fixed. Rejected: `origin/hazzardrust-pilot`, which shares no file with handoff-trace but breaks the stack order. Asked: itm_7dda6ac4f172. Answer: the user chose `feat/handoff-trace (default)`.
  Verdict: stands — the user chose feat/handoff-trace (default) on itm_7dda6ac4f172
- **A2** Spec 4 is measured after the release is installed, as a human step with the measure script in `notes.md`, not as Gate 2 evidence. The crew reads its definitions from the installed plugin cache. Tradeoff: the after bar lands after sign-off. Asked by the pilot: itm_8c8ef7d4d778. Answer: the user chose Measure after release.
  Verdict: stands — the user chose Measure after release on itm_8c8ef7d4d778
- **A3** The short path waits on the leg too. Tradeoff: a ≤2-slice run sees a platform red only at its gate2. Asked by the pilot: itm_cdf0e1e79302. Answer: the user chose Yes, short path too.
  Verdict: stands — the user chose Yes, short path too on itm_cdf0e1e79302
- red team: walked S1's first behaviour against `checks-cli.mjs:20-31`. `--leg` would be refused as a flag at line 30 today, so the test is red first, as it should be. Walked S2 against `ci-gate-wording.test.mjs:13`: the new prose fails the old regex, so S2 owns that test (added to §8). The full wait's 20-min default would time out on Windows, so it got a bound (L4). No seam is half-built by two slices: S2 names S1's flag only in prose.

## 7. Out of scope

- Speeding the Windows or macOS legs (rejected by the analyst as F3).
- Integrate's own selection run (H4) and wait-for polling granularity (H5).
- Logging per-slice timings (the user's "logging" ask); the analyst's measure was enough for this cause.
- The version bump that ships this (itm_f487d65f4984).

## 8. Slices

Width 1; longest stem 2

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | `pilot checks --leg` reads one OS's gate job | 1, 6, 7 | `scripts/checks.mjs`, `scripts/checks-cli.mjs`, `scripts/test/checks.test.mjs`, `scripts/test/checks-cli.test.mjs`, `deck/test/gate2-checks.test.mjs`, `docs/adr/0267-integrate-linux-leg.md` | – | typescript, security | [S1](slices/S1.md) |
| S2 | The crew waits on the leg per integrate and in full once | 2, 3, 4, 5 | `agents/pilot-co-pilot.md`, `agents/pilot.md`, `scripts/test/ci-gate-wording.test.mjs`, `scripts/test/measure-prompt.test.mjs` | S1 (the `--leg` flag) | typescript, security | [S2](slices/S2.md) |

S1 is the walking skeleton: one CLI flag through the Checks seam to a printed line, against a fake host and a live GitHub sha.

## 9. Acceptance evidence

1. On the feature PR's tip, after S1 integrates: `node bin/pilot.mjs checks <sha7> --wait --leg ubuntu-latest` prints `checks green at <sha7> on ubuntu-latest` about 5 min after the push, while `pilot checks <sha7>` still prints `pending: gate (macos-latest), gate (windows-latest)`.
2. A gate2 posted on a scratch deck with the leg line is refused `NOT posted`.
3. The co-pilot and pilot definitions name the leg wait after integrate and one full `--wait 45` before the fundamentalist, and the wording tests are green.
4. After release (A2): the gap measure from `notes.md` on the next ticket run, median ≤ 12.0 min.

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1, 6, 7 |
| S2 | planned | – | – | – | S1 | 2, 3, 4, 5 |
| integrate-linux-leg | planned | feat/integrate-linux-leg | – | – | S1, S2 | 1-7 |
