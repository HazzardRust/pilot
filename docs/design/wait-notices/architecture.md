# wait-notices: wait loops stop flickering the deck

## Overview

- **What changes**: An agent waiting between tool calls for up to 150 s stays on the deck's roster instead of leaving and arriving again. When a wait ends and the next poll starts within 10 s, the deck sends no change notice for either.
- **Why**: Agents now wait in 2-minute rounds. Each round makes every open tab refetch two to four times for news that changes nothing. On the live deck, 34 of 36 notices in 5 minutes carried no write.
- **What you'll notice**: Open tabs refresh far less while agents wait. A killed agent stays on the panel up to 150 s instead of 90 s. A wait that really ends shows on the page 10 s later.
- **Can it be undone**: Two-way door. Two constants and one timer, all in memory. Nothing stored changes.

## 1. Problem

Agents waiting in-turn (2-minute `pilot wait-for` and `pilot wait` rounds, since 508cefe7) make the deck announce changes far more often than anything changes. The roster's 90 s live window is shorter than one wait round, so each waiting agent leaves the roster (a notice) and arrives again on its next tool call (another notice) every round: C1. Every `deck_wait` poll holds its kind's wait at the start and releases it at the end, and a lone waiter's first hold and last release each announce, so each poll is two notices: C3. Every notice makes every open tab refetch (~1.4 CPU-s each on the live deck). The cause was confirmed by experiment with a revert (analysis logbook: 20 notices per 240 s for 5 agents at a 120 s gap, 7 at 60 s; 32 notices per 16 polls, 10 with the hold kept).

## 2. Spec

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | Five agents heartbeating every 120 s for 240 s send few notices. *practitioner: a performance engineer counts notices at the daemon by source, in a bench kept in the repo* | Test on `noteAgent` with a mock clock counting `watchAgents` calls. `bench-deck.mjs --crew` on a scratch daemon, read from the `/api/health` `notices` tally. | ≤ 7 (before 20) |
| 2 | Sixteen `deck_wait` polls, each re-held within 1 s of its release, send few notices. | Test on `holdWait` with a mock clock. The same `--crew` run's poll phase. | ≤ 12 (before 32) |
| 3 | On a deck running this code, roster and hold notices are a small share of all notices over a 5-minute sitting with agents waiting. *assumed* (A2) *practitioner: the same engineer trusts the daemon's own tally over a sitting* | Two `/api/health` reads 5 min apart; `roster-*` + `wait-*` sent deltas over all sent deltas. | ≤ 25 % |
| 4 | Idle rules keep their timing: `quietAt` and the idle tests still use 90 s, and the roster gets its own window. | The idle-wake, listen-idle, fallback, orphan, wait-as, unheard, architect-owner, auditor-owner and awake tests are unchanged in the diff and pass. The 3 tests that change are named in S1. | 0 idle test files changed |
| 5 | *(implied)* A killed agent still leaves the panel, within 150 s plus 1 ms. | Test: `listAgents` at `ROSTER_WINDOW_MS` after the last heartbeat is empty, and 1 ms earlier it is not. | ≤ 150 001 ms (was 90 001) |
| 6 | *(implied)* A kind's last release still reaches the pages when no re-hold follows, 10 s late. | Test: no `wait-release` call before `RELEASE_GRACE_MS`, exactly one at it. | 1 notice at 10 000 ms, 0 before |
| 7 | *(implied)* Hold state stays exact during the grace. `holdsWait` and `quietAt` see the release at once, and only the notice waits. A re-hold within the grace keeps `listening since` from the first hold. *assumed* (A1) | Test: `holdsWait` is false straight after the release. `heldWaits()` after a re-hold within the grace keeps the first `since`. | 0 ms lag on state |

Cannot mean: notices from store writes; `pilot wait-for --file`, which is no deck wait; tool calls longer than 150 s, which still flicker (§7).

## 3. Findings

- `deck/agents.mjs:39` `LIVE_WINDOW_MS = 90_000` is used by `isLive` (`:126`, roster join, `sweepAgents` `:289`, `schedule` `:310`, `listAgents` `:343`) and by `quietAt` (`:276`, the idle rules).
- `deck/agents.mjs:248` `holdWait` announces the first hold and the last release of a kind in a repository, synchronously. `server-tools.mjs:717` holds once per `deck_wait`, and `:732` releases and then calls `noteActive`.
- Readers of hold state: `holdsWait` (`listen-idle.mjs:79`), `heldWaits` (`server-routes.mjs:155`, `view-pool.mjs:118`, `view/reads.mjs:18`), and `quietAt` (`server-wait.mjs:775`). The page reads them on request, so state shown after any refetch is exact.
- Pins on 90 s: `view-agents-reports.test.mjs:51,61-62` (the roster: "seen 91 s ago is past the window", `LIVE_WINDOW_MS === 90_000`). `agents.test.mjs:150-218,277-286` (roster departure). `pilot-state-wait.test.mjs:74-90` pins the last release as told synchronously. The idle tests use `LIVE_WINDOW_MS` only through `quietAt` and `noteActive`.
- The idle rules read `crewSeenAt`, `lastHeardAt` and `quietAt`, not roster liveness. `pilot-state.mjs:34` counts any crew agent on the roster as `working`, so `working` lasts up to 60 s longer (A3).
- press-read-once (landed on `hazzardrust-pilot` at e974b0a5) makes `announce(source)` carry `roster-join`, `roster-leave`, `wait-hold`, `wait-release`. It adds `deck/notice-tally.mjs` and `notices` on `GET /api/health`, and grows `scripts/bench-deck.mjs` to 410 lines with `--press`. Spec 1-3's evidence reads that tally (L1).
- The analyst's benches (`bench/roster.mjs`, 61 lines; `bench/waits.mjs`, 43 lines) live only in a temp scratchpad. They are ported into `bench-deck.mjs --crew` (A4).
- `deck/tools.mjs:81` `MAX_POLL_MS = 120_000`, which is one poll. The roster window is `MAX_POLL_MS + 30_000`.

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Roster (`deck/agents.mjs`) | `noteAgent`, `sweepAgents`, `listAgents`, `watchAgents`, `ROSTER_WINDOW_MS` | liveness by its own window, the sweep timer | in-process |
| Wait holds (`deck/agents.mjs`) | `holdWait → release`, `holdsWait`, `heldWaits`, `quietAt`, `RELEASE_GRACE_MS`, `forgetAgents` | the per-key grace timer and the count-0 entry that keeps `since` | in-process |
| Deck bench (`scripts/bench-deck.mjs`) | `--crew [--agents 5] [--polls 16]` → one notices line per phase | the analyst's two scratch benches | local-substitutable (scratch daemon on a copied store) |

Deletion test: both halves of `agents.mjs` earn their keep, with 6 and 4 callers. Splitting holds into their own module would move 40 lines for no caller's gain. The bench's modes share its daemon start. No fold slice.

## 4. Ubiquitous language

- **Notice**: one `announceChange` call, the `changed` event that pages and waits refetch on.
- **Roster window**: how long after its last tool call an agent stays on the roster, `ROSTER_WINDOW_MS`, 150 s.
- **Live window**: `LIVE_WINDOW_MS`, 90 s, which the idle rules count quiet from. It is unchanged.
- **Release grace**: the 10 s after a kind's last release during which a re-hold cancels its notice.
- **Poll**: one `deck_wait` request, held from park to return.

## 5. Locked decisions

- **L1** Build after press-read-once lands on `hazzardrust-pilot`. `design/wait-notices` merges that tip before `feat/wait-notices` is cut. *Rejected:* building on 0fd905b8, because both runs edit the same `announce` lines in `agents.mjs` and `bench-deck.mjs`, and spec 1-3 read the tally.
- **L2** Two windows. `ROSTER_WINDOW_MS = 150_000` is for roster liveness, and `LIVE_WINDOW_MS = 90_000` stays for `quietAt`. *Rejected:* raising `LIVE_WINDOW_MS` to 150 s, which moves every idle rule by 60 s and breaks spec 4. Also rejected: renaming `LIVE_WINDOW_MS`, which touches about 12 idle test files.
- **L3** The release grace is one unref'd timer per key, kept on the hold entry. The released entry stays at count 0 until the timer fires. `forgetAgents` clears every timer. *Rejected:* a daemon-wide notice throttle, which failed in the previous analysis.
- **L4** Grilling depth: No grilling, the deck's default after 20 min with no answer, not the user's press. The spec in §2 likewise closed Yes by the deck's default, not the user's press. Both are *assumed* until the user confirms them at Gate 1. No design question is posted, and forks are assumed in §6.
- This run's ADR is `docs/adr/NNNN-wait-notices.md`. It amends ADR 0024's L9: membership is judged over the roster window, and a release is announced after the grace.

## 6. Assumed decisions

- **A1** The grace delays the notice only, and hold state changes at once. *Default:* announce-only. *Trade:* after any unrelated refetch inside the 10 s, a page drops `listening` and then gets it back without a notice of its own. *Rejected:* keeping the kind held through the grace, which moves `quietAt` by up to 10 s and breaks spec 4 and `pilot-state-wait.test.mjs:70-71`.
  Verdict: stands
- **A2** Spec 3 is read on a deck running this code: QA's scratch deck from `feat/wait-notices` while the bench and QA's own waits run, and the live deck only after install. *Default:* as stated. *Trade:* the live share is confirmed only after release. *Rejected:* pointing live hooks at a scratch deck, because the hooks post to 4321 only.
  Verdict: stands — the live share is confirmed only after install; QA reads it on a scratch deck
- **A3** `working` on the pilot state line lasts up to 60 s longer for a crew agent, because it reads the roster. *Default:* accept. *Trade:* a crew agent killed mid-wait shows `working` up to 150 s. *Rejected:* giving `pilot-state` its own 90 s window, a third constant for one line.
  Verdict: stands
- **A4** Evidence is both a mock-clock test at the `agents.mjs` seam (the gate) and a `bench-deck.mjs --crew` mode ported from the analyst's scratch benches. *Default:* both. *Trade:* about 90 more lines in a 410-line script. *Rejected:* bench only, which is slow (about 7 min) and not in the gate. Also rejected: test only, which leaves the analyst's measured number with no repo instrument.

red team: S1 attacked against the real files. (1) A re-hold during the grace finds the entry at count 0. With `was === undefined` as the "first hold" test, it would still announce, so S1's behaviour 2 pins 0 notices on a re-hold, and the readers test `count > 0`. (2) A second call of one release on a count-0 entry would underflow. The release guard returns at count 0 (prohibited shortcut). (3) `pilot-state-wait.test.mjs:88-89` asserts the release is told synchronously. It is named as changed, with a tick of `RELEASE_GRACE_MS`. (4) `view-agents-reports.test.mjs:62` pins `LIVE_WINDOW_MS === 90_000`. L2 keeps it true; only `:51,61` move to the roster window. (5) The grace timer must be unref'd, or `node --test` hangs on a held key (L3). Attacked and found sound: `listen-idle.mjs:79` with announce-only grace, and `awake.mjs` (it reads `lastHeardAt`, which has no window).
  Verdict: stands

## 7. Out of scope

Tool calls longer than 150 s, which still flicker. The follow-up is region-only roster events (the analyst's option B: UI and Rune changes). The cost per notice (the per-refetch parse, another ticket). The 15 slow minutes before 13:21. Notices from writes.

## 8. Slices

Width 1; longest stem 1

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | Waiting agents stop refreshing every tab (walking skeleton) | 1-7 | `deck/agents.mjs`, `deck/test/wait-notices.test.mjs` (new), `deck/test/agents.test.mjs`, `deck/test/view-agents-reports.test.mjs`, `deck/test/pilot-state-wait.test.mjs`, `deck/view/agents.mjs`, `deck/pilot-state.mjs`, `scripts/bench-deck.mjs`, `docs/adr/NNNN-wait-notices.md` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |

## 9. Acceptance evidence

1. `node --test deck/test/wait-notices.test.mjs` shows ≤ 7 notices for the 5 agents and ≤ 12 for the 16 polls, 1 release at 10 s, and exact hold state.
2. `node scripts/bench-deck.mjs --crew --store <copy>` prints the agents phase ≤ 7 and the polls phase ≤ 12, from `/api/health`.
3. On a scratch deck from `feat/wait-notices`, with waits running, an open tab stops refreshing every 2 minutes. Two `/api/health` reads 5 min apart give roster and hold notices ≤ 25 % of all notices.
4. The idle test files are absent from the diff, and the gate is green.

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | | | | – | 1-7 |
| wait-notices | planned | feat/wait-notices | | | S1 | 1-7 |
