# reports-out-of-start: a fresh pilot session starts lean

Ticket `itm_d7512818bb13` · base `hazzardrust-pilot` (c6f33380) · ADR 0257

## Overview

- **What changes**: A closing report closes itself once its findings are added. A new session sees at most the last 3 reports, and long ticket texts come shortened.
- **Why**: "starting and instantly filling the session up with bloat": every new session read old reports and whole tickets.
- **What you'll notice**: New sessions start with much less read in, and burn less usage before any work.
- **Can it be undone**: Two-way door; a revert restores the old reads. It affects the pilot's reading only; no stored item changes.

## 1. Problem

The user: "why the flip are you reading all the closing reports that is useless info. at most the last 3 ... we
need to get rid of all the bloat to the pilot." Later: "it is something more than just the closing reports. i think
it is all the bodies of the open tickets, and whatever threads they include." 70+ reports were open on 2026-12-05;
74 were closed by hand on the user's word. Without a fix they pile up again, one per landing.

## 2. Spec

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | A closing report closes itself in the same write as the pilot's `Findings:` reply. | Deck test: after 1 reply `isOpen(report)` is false, its body holds the findings; red before. |
| 2 | Any open read (`deck_read open`, `/api/items?open=1`, the hand-off hook's `openThreads`) returns at most the newest 3 reports; other kinds are untouched. | Deck test: 10 open reports + 2 questions seeded, open read returns 3 reports (the newest) + 2 questions. |
| 3 | *assumed (A3)*: reports already open need no migration; spec 2 hides leftovers past 3. | QA: `deck_read open` on the live deck lists ≤ 3 reports. |
| 4 | The pilot's open read cannot be widened past 20: a larger `limit` is clamped and the answer says `capped`. | Tool test: pilot, `open: true, limit: 100` returns ≤ 20 items and `capped: {asked: 100, limit: 20}`; QA's `limit: 100` is untouched. |
| 5 | *assumed (A1)*: a by-id read of a ticket with a positive `messages` clips a body over 1200 chars and marks it; `messages: 'all'` or a negative window returns it whole. | Deck test: a 13.8k-char ticket body read with `messages: 3` returns ≤ 3k chars JSON and `bodyClipped: 13800`; `'all'` returns it whole. |
| 6 | The pilot's first turn reads by id only the threads whose state waits on it, never widens `limit`, runs no bare `git worktree list`, and knows its Findings reply closes the report. | Pin test on `agents/pilot.md`, 3 asserts; `node scripts/measure-prompt.mjs` pilot row at most its value on c6f33380. |
| 7 | practitioner: performance engineer (measure the start, not the guess): a fresh pilot's first-turn deck reads total ≤ 15k chars on the live deck. | QA: the start measure below rerun on the first fresh session after landing; baseline 25-55k. |

## 3. Findings

Start measure, chars into context on a fresh pilot's first turn (5 transcripts, 2026-12-05/06, script
`start.mjs` in the run's scratchpad; method: tool_result and hook attachment sizes up to the first user prompt):

| Source | Chars | Who |
| --- | --- | --- |
| SessionStart hand-off notice (`hooks/session-handoff.js` `notice`, clipped at `MAX_BODY_CHARS`) | 3.5-5.1k | hook |
| `deck_read open brief`, default 20 | 3.8k | pilot.md:17 |
| same, widened to `limit: 100` (3 of 5 sessions) | 17.6k | pilot habit |
| `deck_read` by id per taken thread, 4-9 threads | 2-4k each, 20-35k | pilot.md:18 |
| one ticket read `messages: -3` (body was an analyst logbook) | 13.8k | pilot |
| `git worktree list` (77 worktrees) | 13-20k | pilot habit |
| fixed: pilot.md 45k, rules 14k, harness instructions 20k, agent list 17k, MCP instructions 12k, deferred tools 14k | ~120k | out of scope (§7) |

The user's claim partly holds: the hook injects ids, not bodies; the bodies come from the pilot's own by-id reads.

- `deck/read.mjs` `selectItems`/`pick`/`windowOf`: the one selection for `deck_read`, `/api/items`
  (`deck/server-routes.mjs:179`), the hand-off hook (`session-handoff.js:545`) and `run-look.mjs:140`.
  `windowOf` returns the whole item when the window covers it, body included.
- `deck/server-tools.mjs:59` `readLimit`: default 20, max 100, reader-blind. `:392` the `deck_read` handler knows `reader`.
- `deck/store-items.mjs:393` `addPilotMessage` appends a `Findings:` reply to the report body; nothing closes it.
  The file is at **799 lines**; `deck/test/facades.test.mjs` caps deck files at 800.
- `deck/store-items.mjs:556` `resolveItem`: report is a `SILENT_KINDS` close, no notice.
- `deck/owed.mjs:28` "report owed" checks a report exists, open or not: closing breaks nothing there.
- `deck/view/reports.mjs:17` lists closed reports too, with `open`: the Reports tab keeps them.
- `agents/pilot.md:17-18` first turn; `:658-666` closing report and its Findings reply.

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| `selectItems` (`deck/read.mjs`) | `selectItems(items, {id, open, limit, brief, messages})`, `windowOf(item, messages)` | the report cap (spec 2), the ticket body clip (spec 5) | in-process |
| `findingsOn` (`deck/closing-report.mjs`) | `findingsOn(item, text, writer, at) -> boolean` | the Findings append now inline at `store-items.mjs:393-397`, plus the close | in-process |
| `readLimit` (`deck/server-tools.mjs`) | `readLimit(args, reader, open) -> {limit, capped?}` | the pilot clamp (spec 4) | in-process |

Deletion test: `findingsOn` earns its place because `store-items.mjs` has 1 line left; deleting it puts the
append and the close back in a capped file. `readLimit` stays one function; the clamp needs the reader it lacks.

## 4. Ubiquitous language

- **Start measure**: the chars a fresh pilot session's first turn puts in context from hooks and tool results.
- **Report cap**: the newest 3 reports an open read keeps.
- **Clipped body**: a ticket body cut to 1200 chars on a positive window, marked `bodyClipped`.
- **Findings close**: the report's close in the write of its `Findings:` reply.

## 5. Locked decisions

- **L1** Grilling depth: forks (user's press on `itm_564b2389f756`). Only A1 forked; the rest stand assumed.
- **L2** The report closes in the Findings reply's own write. Rejected: a daemon sweep, which leaves a window open.
- **L3** The cap lives in `selectItems`, so MCP, HTTP and the hook select alike. Rejected: a cap in the hook or a
  prompt line alone; the prompt cannot enforce, and the hook is one of four readers.
- **L4** A pilot `limit` over 20 is clamped and said, not refused. Rejected: a refusal, which costs a turn and a retry.
- **L5** red team: `findingsOn` moves to `deck/closing-report.mjs` because `store-items.mjs` is at 799/800. The fold
  is ~10 lines, kept inside S1 rather than its own slice: a separate slice would add a stem to an urgent 2-slice cut.
- **L6** The clip applies to `kind: ticket` only. Gate, question and walkthrough bodies the pilot must walk whole.

## 6. Assumed decisions

- **A1** Ticket bodies clipped at 1200 chars on a positive `messages` window (spec 5). Default: clip. Tradeoff: the
  pilot sees the spec's head until it asks `'all'`. Rejected: bodies whole, which keeps 20-35k per start. Posted
  `itm_83795f504053`. User answered "Clip at 1200 chars" (the default, tickets only per L6).
  Verdict: stands — the user chose "Clip at 1200 chars" on itm_83795f504053
- **A2** QA runs on a scratch deck (`PILOT_DECK_DIR` temp) from the worktree's `bin/pilot.mjs`, not the installed
  plugin. Tradeoff: spec 7's live measure waits for the next release on the user's deck. Rejected: QA on the live deck.
  Verdict: stands — a scratch deck keeps the live deck, which a stalled second project also depends on, out of the test
- **A3** Spec 3 reduces to a check, no migration: 74 reports were closed by hand, spec 2 hides any rest. Rejected: a
  one-shot close script, irreversible on the user's store for no gain.

red team: attacked S1's first behaviour against `store-items.mjs` (799/800 lines under `facades.test.mjs`: the inline
close would break the cap, hence L5's fold); the hook's own `openThreads` (it filters a capped open read, so spec 2
covers it); `owed.mjs` "report owed" (counts closed reports, unaffected); the Reports tab (lists closed ones). S1 and S2
share no file and no seam: no stem.
  Verdict: stands — the 74 open reports were already closed on 2026-12-05, so no leftovers need migrating

## 7. Out of scope

- The fixed prompt (~120k, §3): main is proposing it as its own ticket, citing §3's table.
- Pruning the 77 worktrees; spec 6 only stops the pilot listing them bare.
- `pilot tickets` output size (30k here): an architect's read, not the pilot's start.

## 8. Slices

Width 2; longest stem 1

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | The deck keeps reports and ticket bodies out of a start | 1, 2, 3, 4, 5, 7 | `deck/read.mjs`, `deck/closing-report.mjs`, `deck/store-items.mjs`, `deck/server-tools.mjs`, `deck/test/reports-out-of-start.test.mjs` (new), `docs/adr/0257-reports-out-of-start.md` (new) | – | typescript, security | [S1](slices/S1.md) |
| S2 | The pilot's first turn reads only what waits on it | 6, 7 | `agents/pilot.md`, `scripts/test/first-turn-reads.test.mjs` (new) | – | security | [S2](slices/S2.md) |

S1 is the walking skeleton: the deck alone, through the real store and the real `deck_read` handler.

## 9. Acceptance evidence

On a scratch deck (A2):

1. Post a closing report on a ticket, reply `Findings: …` as the pilot: the report reads resolved, its body holds the findings (1).
2. Seed 10 reports and 2 questions open: `deck_read open` and `/api/items?open=1` list 3 reports, 2 questions (2, 3).
3. As the pilot, `deck_read open brief limit 100`: ≤ 20 items, `capped` said; as QA: not capped (4).
4. Read a ticket with a 13.8k body, `messages: 3`: ≤ 3k, `bodyClipped`; `'all'`: whole (5).
5. `agents/pilot.md` first turn reads as spec 6; the pin and `measure-prompt` green (6).
6. After release, on the first fresh session: the start measure's deck reads ≤ 15k (7).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | `slice/reports-out-of-start-s1` | – | – | – | 1, 2, 3, 4, 5, 7 |
| S2 | planned | `slice/reports-out-of-start-s2` | – | – | – | 6, 7 |
| reports-out-of-start | planned | `feat/reports-out-of-start` | – | – | S1, S2 | 1-7 |
