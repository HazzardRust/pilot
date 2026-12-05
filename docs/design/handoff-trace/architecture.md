# handoff-trace: record why a hand-off failed and how long the deck read took

## Overview

- **What changes**: A Handoff failed press records where the hand-off stalled, as a fixed reason such as `deck timeout`. A turn end that declines to clear a hand-off records why. Hand-off deck reads log how long they took, and the deck logs any read it was slow to answer.
- **Why**: Two stopper kinds have no readable cause. Hand-offs that failed (8 events, 33 min) leave rows with no reason. Of the deck reads that timed out, 12 have no cause: nothing says whether the deck or the reader was slow.
- **What you'll notice**: `pilot trace <id>` shows `reason=` on failed, held and let-go rows. `wrapper.log` gains a read-time line per hand-off read. `deck.log` gains a line per slow read.
- **Can it be undone**: Two-way door. The trace gains one optional field and one row kind, which readers skip.

## 1. Problem

A stopped hand-off cannot be explained after the fact. The `failed` row is written when the user presses Handoff failed (`deck/server-routes.mjs:265-269`), and it carries no reason. The look's own reason for not clearing (`deck/run-look.mjs:215-267`) goes to `wrapper.log` keyed by session pid, which cannot be joined to the hand-off item. A deck read that times out logs its wait, but a read that succeeds logs nothing, so a slow deck has no baseline. Nothing on the deck's side says whether it was slow to handle a read or was never given the CPU. The run adds the record. It does not fix the cause.

## 2. Spec

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | A `failed` row, from the user's Handoff failed press on a `handoff` or `crew-handoff`, carries `reason`: the newest `held` reason for that item after its last step, else `stalled before <next step>`, else `no trace`. *(A3 assumed: derived, not chosen by the user)* | deck test through `/reply` on a scratch deck: a hand-off traced only to `posted` → `stalled before handed`; one with a `held` `deck timeout` row after `posted` → `deck timeout`; a crew-handoff traced to `released` → `stalled before granted` | 3 of 3 rows; 0 rows without `reason` |
| 2 | *(implied)* When `turn` declines to clear this session's posted hand-off, the look writes one `held` trace row with item and a reason code: `cooldown`, `closed`, `superseded`, `picked up`, `claimed`, `deck timeout`, `deck refused`, `deck error` or `look threw`. `held` does not move `pilot trace`'s tail. | run-look test: a deck stub past 5 s → one `held` row with reason `deck timeout`, the item the posted id; `timeline` tail is still `waiting: handed` | 9 codes, each from a fixed literal; 1 row per declined turn |
| 3 | A `letgo` row carries reason `idle`. *(A4 assumed)* | run-look test: an idle hand-off's `cleared` → the `letgo` row has `reason: 'idle'` | 1 of 1 |
| 4 | Each one-shot deck read of the look (`turn` 5 s, `cleared` 1.5 s) logs `mod: deck read <op> answered in <ms> ms (<n> items)`. A `cleared` read that fails logs `mod: deck read cleared: the deck did not answer: <what> after <ms> ms`. `turn`'s failure line is unchanged. *(A5: wake polls log nothing)* | run-look test: a stub answering in 300 ms → one line with ms ≥ 300 and the item count; a stub past 5 s → today's timeout line with ms ≥ 5000 and no `answered` line | ms ≥ the stub's delay; 1 line per read |
| 5 | The deck logs `[deck] slow deck_read <ms> ms, event-loop delay max <d> ms` to `deck.log` when a `deck_read` took over 1 s to handle or the loop's max delay since the last read was over 1 s. *practitioner: an SRE splits a client timeout into server-slow and client-starved from both ends' clocks* (A1 answered: include) | test: `noteToolTime('deck_read', 1200, 5)` → one line; `('deck_read', 20, 1500)` → one line; `('deck_read', 20, 5)` and `('deck_post', 5000, 5)` → none | threshold 1000 ms each; 0 lines for other tools |
| 6 | *(implied)* `pilot trace <id>` prints `reason=<code>` on every row that has one. *practitioner: a reader reads one hand-off's cause from the CLI it already uses* | trace test: a fixture `failed` row with reason → the line ends `reason=deck timeout` | 1 of 1 |

The original spec 3, a recount naming the top reason per kind, moved to a follow-on ticket (A2, §7).

## 3. Findings

- `hooks/lib/wrapper-log.js:53-64` `step(row)` keeps only `step, kind, item, ticket, agent, session, version` (plus `root`) as strings of 100 characters or fewer. A `reason` is dropped today. That is the one gate to widen (S1).
- `deck/server-routes.mjs:265-269` writes `failed` with `ids only, never the text` (crew-handoff-trace spec 7, ADR 0208). The reason must be a code, never the user's reply.
- `deck/trace.mjs:11-53` `timeline(rows, id, now)` gives a hand-off's rows and its tail, `waiting: <next>`, from `STEPS` and `DETOUR`. An unknown step as the last row makes the tail `unknown`, so `held` has to be skipped for the tail (S1). `rowsOf` is not exported.
- `deck/run-look.mjs:240-267` `turn` and its `noClear(pid, why)` know `posted` (the item) at every decline after line 248. The decline before it, "this session posted no hand-off", has no item and writes no row. Line 258 already logs `after <ms> ms` on a failed read. `cleared` (297-319) swallows its read's failure silently (312-315).
- `deck/run-look.mjs:300-303`: `letgo` is the designed idle path. `pilot wait` prints LET GO (`deck/wait.mjs:303`), and `pilot handoff --idle` marks it (`scripts/handoff.mjs:226`). It is not a failure.
- `hooks/handoff-mod.mjs:58-63`: "wake polls too often to say each one" (every 30 s). A5 keeps that.
- `deck/server-tools.mjs:695-696` `runTool(name, args, signal)` routes every tool. It is the one seam that sees a `deck_read`'s handling time. `deck/daemon.mjs:79-92` tees stderr into `deck.log`.
- **Live record, 2026-11-26 to 2026-12-03** (`~/.claude/pilot/handoff-trace.jsonl`, 1179 rows): C6 is 5 `letgo` handoff, 3 `failed` handoff and 1 `failed` crew-handoff. One item, `itm_e33dd7353c7f`, went `letgo` then `failed` 10 min later.
- **Boot race (C7)**: `wrapper.log` holds 37 C7 lines: 16 `lane: deck read failed (connect ECONNREFUSED …)`, 9 `mod: could not release the co-pilot at start (ECONNREFUSED)` and 12 `mod: no clear N (the deck did not answer: TimeoutError after N ms)`. The 25 refusals come in lane+mod pairs 1 s apart, each about 2 s before a `deck started` trace row: 2026-11-26 10:54:19/21, 11-30 03:27:14/16, 12-02 04:21:20/22 and 12-03 13:46:24/25. A session start is racing the deck's start, so that cause is known. It is ticket itm_3868ba78afa0, queued and not merged (adjacent surface). Only the 12 turn-read timeouts are unexplained, and they are what S2 and S3 instrument.
- `origin/feat/stoppers-recount` `docs/design/stoppers-recount/architecture.md` §7: "Hand-off trace reasons (itm_e70537879f73): a later run may add a reason column to C6." Its S5 owns `deck/stopper-logs.mjs`, which is not on the base. Its C7 matches `deck did not answer`, `deck read failed` and `ECONNREFUSED`, so spec 4 keeps the turn line's text.

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| trace writer | `step(row)` | the field whitelist, now with `reason` (`REASON` shape check) | local-substitutable (`PILOT_DECK_DIR` file) |
| trace reader | `timeline(rows, id, now)`, `failedReason(rows, id)`, `traceRows()` | `held` skipped for the tail; the press reason derived from the same `STEPS`/`DETOUR` | in-process |
| the look | `look(op, args, deps)` | `held` rows from `noClear`, the read timer around `deps.read` for `turn`/`cleared`, `letgo`'s reason | in-process (`deps.read`, `deps.clock` stubs) |
| deck tool timing | `noteToolTime(name, ms, loopDelayMs)`, `loopDelayMax()` | the event-loop histogram and its reset, the 1 s rule | in-process |

Deletion test: removing `failedReason` would push the stage logic into `server-routes.mjs` beside `timeline`'s copy, so it stays. `noteToolTime` is kept apart from `runTool` so the rule is testable without a daemon. No fold slice: no shallow module is touched.

## 4. Ubiquitous language

- **reason code**: a short lower-case literal from a fixed set on a trace row, never deck or user text.
- **held row**: a `held` trace step, a turn end that declined to clear this session's posted hand-off. It does not advance the hand-off.
- **one-shot read**: the look's `turn` or `cleared` deck read, as against the 30 s wake poll.
- **slow read**: a `deck_read` the deck handled in over 1 s, or one met with an event-loop delay over 1 s.

## 5. Locked decisions

- **L1** The depth answer is "forks": only decisions whose paths fork the deliverable are posted, and the rest are assumed here (itm_a1ab43b80cca).
- **L2** A reason is a code from a fixed set, written by the writer that sees the cause, and checked by `step` against `^[a-z][a-z ]{0,39}$`. Rationale: the trace's ids-only rule (ADR 0208, spec 7) holds. Rejected: free text `why`, which could carry deck text into a file anyone can read.
- **L3** A decline is a trace row (`held`) keyed by item, not only a `wrapper.log` line keyed by pid. Rationale: the cause joins to the hand-off in one file. Rejected: adding the item id to the log line, which makes every reader join two files.
- **L4** `turn`'s failure line keeps its text, and a success gets a new line. Rationale: stoppers-recount's C7 regex and `deck/test/run-look.test.mjs:480` read it. Rejected: one unified read line.
- **L5** Base `hazzardrust-pilot`. No file is shared with stoppers-recount. Rejected: basing on `feat/stoppers-recount`, which is mid-run.
- **L6** The run's ADR is `docs/adr/NNNN-handoff-trace.md` (cited ADR NNNN until landing numbers it). It amends ADR 0208 with `reason` and `held`.

## 6. Assumed decisions

- **A1** (spec 5, itm_82218972dc22) Deck-side timing in this run. Default: include, as S3. Trade: one more slice, about 100 lines. Rejected: client side only, which can again end at "timeout under a suite, no cause".
  Answer: Include deck-side timing (user, itm_82218972dc22).
  Verdict: stands — the user chose include on itm_82218972dc22
- **A2** (original spec 3, itm_a0a4397895f4) The reason tally on `pilot stoppers` comes after stoppers-recount lands, as a follow-on ticket. It also splits `letgo` from `failed` in C6 and counts `deck refused` before `deck started` as `deck starting`. Trade: the tally waits for that landing. Rejected: basing this run on `feat/stoppers-recount`.
  Answer: Follow-on ticket (user, itm_a0a4397895f4). The pilot posts the proposal.
  Verdict: stands — the user chose the follow-on on itm_a0a4397895f4; it is queued as itm_8a5dbccb5efc
- **A3** (spec 1) The `failed` reason is derived at the press from the trace. Trade: it names where the hand-off stalled and the last decline, not what the user saw. Rejected: a reason the user picks on the press, which is a new UI and free text the trace bars.
  Verdict: stands — the user's standing rule keeps deck and user text out of the trace, and a press carries no reason of its own
- **A4** (spec 3) `letgo`'s reason is the constant `idle`. Trade: it adds no information beyond marking let-go as by design. Rejected: idle minutes from `pilot wait`, which needs `scripts/handoff.mjs` and the idle mark to carry a number.
  Verdict: stands — letgo is the designed idle path; the queued follow-on counts it apart from failed
- **A5** (spec 4) Wake polls log no latency. Trade: a let-go session's reads have no record. Rejected: logging every 30 s poll (120 lines an hour), against `hooks/handoff-mod.mjs:58-60`.
  Verdict: stands — a line per 30 s poll would swell wrapper.log, which stoppers-recount's S5 reads
- **A6** (spec 5) The 1 s threshold for a slow read. Trade: reads between 0.1 and 1 s go unlogged. Rejected: logging every read, which floods `deck.log` (every `pilot wait` and pane reads).

red team: S2 writes `held` through `step`, so a `reason` the whitelist drops would pass S2's own row-shape test only once S1 lands. S2 therefore stays after S1 (`step`).
red team: `trace-deck.test.mjs:84` anchors ` failed crew-handoff item=<id>$`, which S1's `reason=` suffix breaks. S1 owns that test file.
red team: with `held` as the last row, `timeline` gave the tail `unknown` (`deck/trace.mjs:51`). S1 skips `held` for the tail, and S2's behaviour checks the tail.
red team: a deck so starved that it handles a read after the client has aborted shows small handling ms. Spec 5 also logs on loop delay over 1 s, so the starved case still leaves a line.
  Verdict: stands — 1 s sits under the 5 s client timeout and over the 1.07 s scratch maximum seen under the suite only marginally; revisable from the first window's data

## 7. Out of scope

- The reason column and `letgo`/`failed` split in `pilot stoppers` (A2, a follow-on after stoppers-recount).
- The boot race fix (itm_3868ba78afa0, queued).
- Fixing either cause. This run records them.
- The archive page's trace rows. They show what the row carries, and no change is planned.

## 8. Slices

Width 2; longest stem 2

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | A Handoff failed press records where the hand-off stalled | 1, 6 | `hooks/lib/wrapper-log.js`, `hooks/test/trace-step.test.js`, `deck/trace.mjs`, `deck/test/trace.test.mjs`, `deck/server-routes.mjs`, `deck/test/trace-deck.test.mjs`, `docs/adr/NNNN-handoff-trace.md` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |
| S2 | The look records why it held a hand-off and how long its read took | 2, 3, 4 | `deck/run-look.mjs`, `deck/test/run-look.test.mjs` | S1 (`step`'s `reason`, `held` in `timeline`) | `pilot:typescript-reviewer` | [S2](slices/S2.md) |
| S3 | The deck logs a slow read with its event-loop delay | 5 | `deck/slow-read.mjs` (new), `deck/server-tools.mjs`, `deck/test/slow-read.test.mjs` (new), `deck/README.md` | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S3](slices/S3.md) |
| S4 | Fix the windows red of the slow-read daemon test | 5 (added) | `deck/slow-read.mjs`, `deck/test/slow-read.test.mjs` | S3 (`slow-read.mjs`) | `pilot:typescript-reviewer` | [S4](slices/S4.md) |

## 9. Acceptance evidence

1. On a scratch deck (temp `PILOT_DECK_DIR`, own port), post a hand-off and press Handoff failed. `pilot trace <id>` shows `failed … reason=stalled before handed` (spec 1, 6).
2. With a deck stub past 5 s, a turn end leaves `held … reason=deck timeout` in the trace and today's timeout line in `wrapper.log`. With a 300 ms stub it leaves `mod: deck read turn answered in ≥300 ms` (spec 2, 4).
3. An idle hand-off's let-go row reads `reason=idle` (spec 3).
4. During a full `npm test` against a scratch daemon, `deck.log` shows any `[deck] slow deck_read` lines. QA quotes the count, 0 or more (spec 5).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1, 6 |
| S2 | planned | – | – | – | S1 | 2, 3, 4 |
| S3 | planned | – | – | – | – | 5 |
| S4 | planned | – | – | – | S3 | 5 |
| handoff-trace | planned | feat/handoff-trace | – | – | S1, S2, S3, S4 | 1-6 |
