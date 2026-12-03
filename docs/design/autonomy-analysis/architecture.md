# autonomy-analysis: what stops unattended runs, and what would remove each stop

Ticket `itm_916cf5c53fc9` · base `hazzardrust-pilot` (21821b4d) · no ADR (no structural change; L6) · merge: none (no other red ticket)

## Overview

- **What changes**: No code ships. Every stop that left an unattended run waiting on you since 2026-11-21 gets counted from the records into one committed ledger. Each count has the command that reproduces it. Then the stops get analysed, and you get one ranked proposal with a remedy for each.
- **Why**: Overnight runs keep stopping and waiting for you. Until now each fix has come from one night's anecdote, not a full count.
- **What you'll notice**: A ledger file in the feature PR. After that, one proposal on the deck ranked by minutes lost, with each row's remedy, cost and the count it should lower. Nothing becomes a ticket without your yes.
- **Can it be undone**: Yes. It only adds documents and a deck proposal.

## 1. Problem

The user, on `itm_091b7975da69`: "we can move on to opportunity analysis to find a solution that can improve the
autonomy". After a night away they come back to runs that stopped and waited for them: voided calls, real refusals, red
gates under load, idle nags, lost trailers at a clear. Each has been chased one at a time.

## 2. Spec

Proposed to the user on `itm_433500999fdf` (default Yes); *assumed* until answered.

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | Stopper census: every stop since 2026-11-21 after which an unattended run waited on the user or ended part-built, grouped by kind, each with its count, minutes waited and the record it came from (practitioner: SRE, interrupt tally). | `stoppers.md`: all 5 named kinds have a row (a 0 is allowed), plus every other kind with >= 3 events; 0 rows without a source. |
| 2 | Ranked by minutes lost, not by count (practitioner: Pareto, the andon log). | One sorted table; the cumulative-share column reaches >= 80 % by its last starred row. |
| 3 | Each stopper has one remedy with its expected effect on the count and its cost in slices. A stopper with a confirmed cause gets a fix. One without gets a "find the cause" or "mitigate without it" row, marked as such. | The proposal: 0 stoppers without a row; every row has an effect, a cost and its Kind. |
| 4 | Posted as one proposal; 0 tickets posted without the user's Yes. The 4 already-ticketed items are rows marked `ticketed`, not new. | Deck: 1 proposal under the ticket. `itm_ddbd9b006a99`, `itm_0385640d8802`, `itm_243f654672af`, `itm_fc202cf9174b` appear only as `ticketed`. |
| 5 | Each row's after-bar is a rerun of the same ledger command after its remedy lands (practitioner: the next unattended night). | Every ledger row carries a command; QA reruns all of them on the frozen copy and gets identical counts: 0 rows differ. |

Cannot mean here: re-running the 7 refusal replays of `itm_823a16499a18` and `itm_10a3455b3bb9`. They took 109 sessions with
no cause found, and the user leaned "stop" on `itm_091b7975da69`. Those 7 refusals enter the census as a counted row only.

## 3. Findings

**Raw material** (measured 2026-12-03, read-only, `~/.claude/pilot`)
- `classifier.log`: 639 rows, 2026-11-21T11:59Z to 2026-12-03T07:59Z. 593 `no-verdict` ("Classifier unavailable", which includes the voided siblings). 46 `refused`: 23 [Undermining Oversight], 22 [Destructive or Unwanted Actions], 1 [Unauthorized Access]. Each row has `when`, `repo`, `ticket`, `agent`, `tool`, `command`, `verdict`. **`command` can hold secrets: never copied out.**
- `deck.json`: 1790 items. `resolvedBy`: pilot 905, deck 198, architect 151, qa 48, problem-analyst 12, auditor 3. `deck` means the default timer closed it with no answer (`postedAt`, `resolvedAt` give the minutes).
- `docs/design/*/run.json`: 115 records with friction, 2968 rows, 254 of them `kind: drain` with a `size`. `deck_status` keeps only the newest 40 per record, so these counts are a **lower bound**.
- `handoff-trace.jsonl`: 1074 rows of hand-off steps from 2026-11-26 (`pilot trace`).
- Prior analyses: `itm_d14e9f571444` C1 confirmed (`hooks/deck-author.js` rewrites a `deck_*` call's input, voiding its siblings' review; 61 of 68 blocked calls), ticketed as `itm_ddbd9b006a99`. C2 (7 real refusals) has no cause after 109 sessions (`itm_823a16499a18`, `itm_10a3455b3bb9`).

**What the run leans on**
- `pilot:pilot-opportunity-analyst` (`feat/opportunity-analyst`, PR #189; S1-S5 integrated, S4 re-pin running, not on base). Its input is a **case**: a finished problem analysis with at least one confirmed cause over the small-fix bar (> 3 slices, > 30 min, or a second Causes pass). It names "a problem with no confirmed cause" out of scope (`agents/pilot-opportunity-analyst.md:3`). The pilot spawns it on `handover:` (`agents/pilot.md:82-85` on that branch).
- So of the 5 named stoppers only voided calls has a confirmed cause, and its fix is 1 slice, already ticketed: under the bar. **The request as written does not reach the opportunity analyst**; spec 1-2 are a problem analysis's Appraise and Specify. Hence A5 and A2.
- `pilot:pilot-problem-analyst` (on base): Appraise lists concerns with counts, Specify writes IS / IS NOT, and Confirm runs experiments. It is spawned by the pilot only (`agents/pilot.md` `## A problem goes to the analyst`). The co-pilot's Agent list has neither analyst, so S2 cannot run under a co-pilot (red team, L3).
- Friction, twice, on the cost of measures that live only in temp: `author-passthrough` "spec 4's measure scripts were deleted" (~8 probe runs to recover); `deck-store-speed` "analyst probe tools deleted at cleanup". This is why the ledger is committed with its commands (A1).

**Seams** (deepening pass)

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| the stopper ledger | `docs/design/autonomy-analysis/stoppers.md`: cutoff line; table `kind, count, minutes, share, cum %, source, command, known as` | every count the analysis and each after-bar reads | prose file, committed |
| the census case | a problem-analysis brief naming the ledger as Appraise input; out `handover:` per S2 | how census rows become confirmed causes | prose message |
| the proposal | ticket-making's table plus opportunity-analysis's Kind and Rooted-in | the remedies, ranked | deck item |

Deletion test: the ledger survives. Without it, every after-bar re-derives its count and the deleted-measure friction
comes back. No module is shallow enough to fold, and no code changes, so there is no fold slice.

## 4. Ubiquitous language

- **Stopper**: an event after which an unattended run waited on the user or ended part-built. Friction that cost only tokens is not a stopper.
- **Unattended**: the user answered no deck item for the stretch. Its evidence is a `deck`-resolved item, the default timer.
- **Ledger**: `stoppers.md`, one row per stopper kind, each with its rerunnable command.
- **Cutoff**: the timestamp every ledger command stops at, so a rerun counts the same events.
- **Minutes lost**: the time a run waited on a stopper, from `postedAt` to `resolvedAt`, or the record's own times.

## 5. Locked decisions

- **L1 No product code.** The run ships a ledger and a proposal; remedies are each their own ticket after the user's Yes. Rejected: building fixes in this run, which ranks before measuring.
- **L3 S2 is the pilot's, not a co-pilot's.** It spawns the problem analyst with the ledger, then the opportunity analyst on `handover:`. The co-pilot runs S1 only.
- **L4 Window** from 2026-11-21T11:59Z (the first `classifier.log` row), up to a cutoff S1 names. The 2026-12-03 night is a column, not the whole window. Rejected: one night alone, which ranks on 1 sample.
- **L5 Only counts, ids, timestamps and repo-relative paths are committed.** Never a `command`, item body or transcript line, because `HazzardRust/pilot` is pushed.
- **L6 No ADR**: nothing structural changes; the findings live in `stoppers.md` and the proposal.
- **L7 Grilling depth: forks** *(assumed)*: `itm_eb9dd982bffe` closed by the deck's default with no answer from the user.

## 6. Assumed decisions

- **A1 The census is a committed ledger with a command per row** (B2). Default: `stoppers.md` written by S1, each row's command a one-line `node -e` or `pilot` call against the store, cutoff-bounded. Cost: the commands are prose to copy, not a tested tool. Rejected: a committed `stoppers` script (code, a test, a slice of its own, for a count run a handful of times).
  Verdict: stands — no code to maintain; two friction rows tonight record deleted measure scripts, a committed command per count answers that
- **A2 Every confirmed cause goes to the opportunity analyst, whatever the small-fix bar says** (B3 of the early findings). The user asked for opportunity analysis by name. Unconfirmed stoppers enter its proposal as `find the cause` or `mitigate` rows, rooted in their IS / IS NOT row. Cost: an Opus widening run on a 1-slice cause. Rejected: following the bar, which sends nothing to it.
  Verdict: stands — the user's Yes on itm_14aaddbf0e0b named the opportunity analyst for this; its bar is not moved, only this run's hand-over
- **A3 The confirm budget**: the problem analyst confirms causes for at most 3 stoppers, the top by minutes that have no prior analysis, each in about 60 min. C1 and C2 are not re-run. Cost: lower-ranked stoppers get mitigation rows only. Rejected: every stopper (C2 alone took 109 sessions).
  Verdict: stands — bounded spend; C1/C2 not re-run matches the user's lean to stop on itm_091b7975da69
- **A4 QA environment** (`itm_4c028f1e382d`). Default: QA reruns every ledger command on a frozen copy of the store and gets identical counts; the user marks every proposal row keep or drop on the real deck. Cost: ~20 min of the user's reading; remedies are not tried here. Rejected: a scratch deck with seeded stoppers.
  Closed by the deck's timer on the default (no answer in 20 min); not the user's choice.
  Verdict: stands — deck timer took the default on itm_4c028f1e382d, no user answer; a frozen store copy keeps counts rerunnable

- **A5 Problem analysis first, opportunity analysis on what it confirms** (B1, `itm_0ff007309829`). The deck's timer closed it on the default, with no answer from the user. Cost: the census waits on a problem analysis before any widening. Rejected: the opportunity analyst alone on an unconfirmed census, which its own scope refuses. Rejected also: waiting for #189 and then one run, which delays S1 for no gain.
  Closed by the deck's timer on the default "Problem analyst first"; no user answer.
  Verdict: stands — deck timer took the default on itm_0ff007309829, no user answer; S1 needs nothing from #189 so it does not wait on the yellow queue

## 7. Out of scope

- Any remedy's implementation; each is a ticket on Yes.
- Re-running the C2 replays (strategy 2 of `itm_091b7975da69`).
- Changing the opportunity analyst's scope or the small-fix bar in its files (A2 applies to this run's brief only).
- Changing what `deck_status` keeps of friction (it caps at 40). That is a candidate row if the census ranks it.
- Measuring a live night; the census reads the records.

## 8. Slices

Width 1; longest stem 2

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | The stopper ledger counts every stop since 2026-11-21, ranked by minutes lost | 1, 2, 5 | `docs/design/autonomy-analysis/stoppers.md` (new) | – | security | [S1](slices/S1.md) |
| S2 | The census becomes one ranked proposal of remedies | 3, 4 | the deck proposal; the analysts' logbooks (temp) | S1 (`stoppers.md`) | – (the user reads it) | [S2](slices/S2.md) |

S1 is the walking skeleton. Ledger in hand, anyone can see which stop costs the most nights. It can start now, before #189 lands.
S2 also needs `itm_68c5ee58f5e2` (PR #189) on the base, because its handover step is that ticket's S3-S4. The deck queue orders the two tickets, not an `after`. If #189 has not landed when S1 is integrated, S2 waits.

red team:
- S2 has no executor under a co-pilot, whose Agent list has no analyst. Moved to the pilot (L3).
- S1's counts drift as the store grows, so a rerun would differ. Every command is bounded by S1's cutoff (§4), and QA reruns on a frozen copy (A4).
- `run.json` friction keeps the newest 40 rows, so counts from it undercount. S1 labels them `>=`, and minutes come from `deck.json` and `classifier.log`, which are not capped.
- `classifier.log` `command` and item bodies can carry secrets in a pushed repo. L5 bans them, and S1's reviewer is security.
- `no-verdict` mixes voided siblings with real outages ("Classifier unavailable" is the logged reason for both). S1 splits them by a sibling `deck_*` call in the same response where the record allows; otherwise it reports them as one row, named mixed.
- The opportunity analyst by its own bar would not run on a 1-slice cause; A2 states the override in S2's brief.

## 9. Acceptance evidence

1. `stoppers.md` on the feature PR: the 5 named kinds and any >= 3-event kind, each with count, minutes, source and command (spec 1).
2. Its sorted table with the cumulative share, past 80 % at the last starred row (spec 2).
3. QA reruns each command on the frozen copy: identical counts, n of n (spec 5).
4. One proposal on the deck: a row per stopper with Kind, effect, cost; the 4 ticketed items marked `ticketed`; no new ticket before Yes (spec 3, 4).
5. The user marks every row keep or drop (A4).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | `slice/autonomy-analysis-s1` | – | – | – | 1, 2, 5 |
| S2 | planned | – (deck proposal) | – | – | S1 | 3, 4 |
| feature | planned | `feat/autonomy-analysis` | – | – | S1, S2 | 1-5 |
