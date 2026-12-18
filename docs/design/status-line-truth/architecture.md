# status-line-truth: per-session context, no expired limits

Ticket `itm_d749dad7babf` · base `hazzardrust-pilot` (db4ac414) · after deck-media (`itm_779d90aedb4c`) and archive-speed (`itm_6f474cbd3bed`) land · ADR NNNN

## Overview

- **What changes**: Context usage is kept per session, not per folder, and each deck tab shows its own session's. A limit past its reset time is dropped everywhere. A scratch deck and its sessions use their own usage file.
- **Why**: Two sessions in one folder overwrote each other's figure. An agent was told to "wrap up now" for a limit that had reset 4 days earlier. A scratch deck showed live usage.
- **What you'll notice**: Each tab keeps its own figure. An expired limit reads "unknown" until the new window is reported. A fresh scratch deck reads "unknown" until its own session reports. The deck shows ctx as a count, like the status line.
- **Can it be undone**: Two-way door. The file is rewritten on every refresh, and an older reader reads the new entries as no figure, never a wrong one.

## 1. Problem

The user, on the deck header: "where does it source the values from when multiple session are open? multiple decks?" It sources
them from one file, `~/.claude/context-usage-state.json`, written by every pilot session's status line. Context is keyed by folder, so
the last writer wins (E1). A limit is carried forward and shown past its `resetsAt` (E2). A scratch deck reads the live file.

## 2. Spec

Lines 1-4 are the ticket's draft, sharpened; 1b and 2b are found issues built here; 5 is the edge-case table's bar.

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | Context is stored per Claude session id, and a deck tab shows the session that owns its run, never another's. | Test through `entryFor`: two sessions in one dir → 2 entries kept, each run's tab gets its own (before: 1, the last writer's). Live: two pilot sessions in one dir, both tabs looked at, 0 showing the other's figure. |
| 1b | *found* The context-size guard and the deck's chain read the same per-session entry. | Test: `countAt(dir, snapshot, owners)` returns the owner's count with a sibling's newer entry in the same dir: 0 of 2 sibling cases read the sibling's; the chain's `pastMark` reads it (before: whichever wrote last). |
| 2 | A limit whose `resetsAt` has passed is not shown by either deck, not drawn by the status line, not alerted by the hook and not carried forward by the writer. | Tests through `liveLimit`: a 95% 5-hour limit 1 s past reset → `/api/usage` `session: null`, 0 alert lines, no `ses` segment, not in the written file (before: shown 4 days past, alert "Wrap up now"). |
| 2b | *found*, practitioner: rate-limit monitoring. Several sessions report one account limit: the later window wins, and inside one window the higher reading wins. | Test through `mergeLimit`: a stored 85% then a write of 40% for the same `resetsAt` → 85% kept; a later `resetsAt` at 3% → 3% (before: last writer, 40%). |
| 3 | A scratch deck reads its own usage file, and sessions it starts write that file; the live file is untouched. | Test: scratch daemon env has `PILOT_USAGE_FILE` in its dir; hooks write `statePath()` under that env. Live: scratch `/api/usage` differs from the live deck's; the live file's mtime unchanged by a scratch session (before: identical, 62%). |
| 4 | *assumed A1* The deck shows ctx as the status line's token count, banded on the guard's marks, whenever the entry has tokens. | Test: an entry `{tokens: 172620, ctx: null}` → the view's ctx `173k` (before: null). Live: 2 headers (web, Rune) read the same count as the line, 0 percentages of the window. |
| 5 | Every edge case in §2.1 shows what its row says. | All 10 rows of §2.1 shown by the test or look its row names; 0 rows without one. |

Line 4 cannot mean tokens ÷ window here: `used_percentage` is taken against about 400,000 tokens while `context_window_size`
says 1,000,000 (ADR 0264). Probe, read-only: the live file's pilot entry is `ctx 43, tokens 172620, window 1000000`, so
tokens ÷ window would read 17%.

### 2.1 Edge cases: several sessions, several decks

| Case | What the user sees after | Slice, evidence |
| --- | --- | --- |
| Two pilot sessions in one folder | Each tab its own ctx; each status line its own. | S2 test, live look |
| A pilot and a plain `claude` in one folder | Plain sessions use the user's `statusLine` (claude-meter, `~/.claude/settings.json:37`) and write nothing; the tab shows the pilot's. | S2 live look |
| A pilot after `/clear` (hand-off) | The cleared session's new id is owned by no run; the tab shows the newest entry in its folder that is its own or unowned, so the new figure replaces the old within 1 refresh (A3). | S2 test |
| A run whose session has not reported, or older than 12 h | ctx hidden, as today; never a sibling's. | S2 test |
| Two folders | Unchanged: each its own (case logbook:41). | S2 test |
| A limit 1 s past reset; a limit with no `resetsAt` | "unknown" / shown as today (no reset to judge, L6). | S1 tests |
| One session reports an older reading of the same window | The higher figure stays (2b). | S1 test |
| Live deck plus scratch deck | Each its own file; a scratch deck reads "unknown" for all 3 figures until its own session reports (A2). | S3 test, live look |
| Old and new plugin versions writing the file at once | Old writers keep every fresh entry whatever its key (`statusline.js:194-198`); old readers find no folder key and read no figure, never a wrong one (A4). | S2 test on an old-shape file |
| The usage log | Still one ctx per folder, never a session id (ADR 0043). | S2 test |

## 3. Findings

- `hooks/context-usage-statusline.js` (378 lines): the one writer. `buildState` (:226-235) carries `session`/`weekly` forward with no reset check (:230-231); `decksWith` (:190-211) keys by `repoKey(dir)` with `session_id` on the entry; `buildLine` (:300-312) draws the payload's limits unchecked; `STATE_PATH` fixed at home (:43).
- `hooks/context-usage-alert.js` (272): reads top-level `session`/`weekly` (:152-166), no reset check; `STATE_PATH` fixed (:36). Measured by the case: a 95% limit reset 4 days earlier gave "Wrap up now".
- `hooks/context-size-guard.js` (799, 1 under the 800 bar of `scripts/test/line-bar.test.mjs:16`): `deckReading` (:253-263) finds by dir then checks `session_id`; `countAt(dir)` (:303-319) by dir with no session; `snapshotPath` fixed (:158-160).
- `deck/usage.mjs` (179): `usageFile()` honours `PILOT_USAGE_FILE` (:45); `limitOf` (:75-78) no reset check; `ctxFor` by `repoKey` (:105-116); `readSnapshot` for the usage log (:164-179); `DECK_WINDOW_MS` re-declared (:88, statusline :163).
- `deck/chain.mjs:24,78` and `deck/posted-step.mjs:16-23` call the guard's `pastAdvisoryAt`/`countAt(repo)` by folder.
- `deck/client.mjs:144` `SESSION_KEY = crypto.randomUUID()`, sent at `/api/runs` (:295) and stored as `run.session` (`deck/runs.mjs:51,155,169`, `[\w-]{1,200}`). Probe: `echo $CLAUDE_CODE_SESSION_ID` = `2979bd59-…`, the live file's pilot entry `session_id` = `2979bd59-…`: the client's env carries the status-line payload's id.
- `deck/store-runs.mjs` (799) and `deck/server-routes.mjs` (795) sit at the line bar; neither is edited (L2).
- `deck/view/usage.mjs` (31), `deck/ui/js/usage.mjs` (145), `deck/rune/src/regions/usage.rs` (129): the header readout, percent only.
- `deck/scratch.mjs:121`: daemon env sets `PILOT_DECK_DIR`, `PILOT_DECK_PORT`, `PILOT_DECK_NO_OPEN`; `deck/session.mjs` passes the daemon's env to sessions it starts, `PILOT_DECK_*` kept.
- `scripts/install-settings.mjs:554`: below reach `everything` the pilot's status line comes by `pilot start`, so only pilot sessions write the file.
- **unconfirmed**: whether `/clear` changes the payload's `session_id` under a live client (S2 behaviour 3 covers both answers); whether an idle session's payload carries an older limit reading (S1 behaviour 3 tests the rule either way).
- Neighbours: deck-media and archive-speed own `deck/server-routes.mjs`, `deck/ui/js/live.mjs`, `deck/ui/deck.css`, `deck/ui/js/time.mjs`; this run edits none of them. Neither owns a usage hook.

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| usage state (`hooks/lib/usage-state.js`, new, CJS) | `statePath()`, `readState()`, `liveLimit()`, `mergeLimit()`, `nextDecks()`, `entryFor()`, `ENTRY_WINDOW_MS` | the path rule (3 hard-coded copies), the 12 h window (2 copies), the reset check (0 today, 4 places need it), the map's keying (5 readers) | local-substitutable: a file under `PILOT_USAGE_FILE` |
| usage reader (`deck/usage.mjs`) | `readUsage(dir)`, `readSnapshot()` | owner lookup from the store's runs, the view's ctx shape | in-process |

Deletion test: deleting `usage-state.js` puts the reset check back in 4 places and the keying in 5. `deck/view/usage.mjs` is a 10-line pass-through but is the Rune's region contract and stays. The fold is not its own slice: S1 creates the seam with its first users (under 200 lines), S2 widens it.

## 4. Ubiquitous language

- **entry**: one session's context reading in the file: `{dir, ctx, tokens, window, at}` under its session id.
- **owner**: the Claude session id a run registered (`run.session`).
- **unowned entry**: an entry whose session id no stored run holds, such as a session after `/clear`.
- **live limit**: a 5-hour or weekly reading whose `resetsAt` is in the future or unknown.

None is lasting; nothing goes to `GLOSSARY.md`.

## 5. Locked decisions

- **L1** The `decks` map stays, keyed by session id, each entry carrying `dir`. Rejected: a new `sessions` map, which an old writer drops on every write (`buildState` rebuilds five keys, statusline :228-234); one file per session (case R2, later: lost update unmeasured).
- **L2** The owner is the client's `SESSION_KEY`, now `process.env.CLAUDE_CODE_SESSION_ID` when set, else a random UUID as today. No store, route or run-shape change. Rejected: a new `claude` field through `/api/runs`, `registerRun` and `newRun`, which pushes two files past the 800-line bar.
- **L3** One module, `hooks/lib/usage-state.js`, dependency-free CJS, owns the path, the window, the keying and the reset rule; the deck loads it with `createRequire` (precedent `deck/chain.mjs:24`). It supersedes D16's re-declared path. Rejected: a fix in each of four readers.
- **L4** The path is `PILOT_USAGE_FILE` else `~/.claude/context-usage-state.json`, for the writer, the alert hook, the guard and the deck alike.
- **L5** `mergeLimit`: a later `resetsAt` wins; equal `resetsAt` keeps the higher pct; an expired one is dropped. Rejected: last writer wins (2b).
- **L6** A limit with no `resetsAt` is live: nothing says it reset. Rejected: dropping it, which hides a real limit on payloads that omit the time.
- **L7** The usage log keeps `decks` as folder → ctx, the newest entry per folder, and never a session id (ADR 0043).
- **L8** Grilling level is Functionality, pressed by the user on itm_4841f1dc08f3: only functionality-level assumptions are posted; technical ones stand assumed, listed at Gate 1.
- **L10** QA environment, pressed by the user on itm_26046caf02ea: this machine, two real pilot sessions in one folder plus a scratch deck beside the live deck, all reading and writing a copy of the usage state file through `PILOT_USAGE_FILE` (honoured by every hook from S1); the live usage file is never touched.
- **L9** The run's ADR is `docs/adr/NNNN-status-line-truth.md` (L1-L7), cited ADR NNNN; the landing numbers it.

## 6. Assumed decisions

- **A1** *assumed*, Level: functionality, posted itm_4d5483c434b1. The deck header (web and Rune) shows ctx as a token count banded on the guard's marks, as the status line does (ADR 0264's follow-on). Tradeoff: one more slice and a Rune edit. Rejected: keep the percentage and drop spec 4.
  Answer (user, 2026-12-15T09:10:58Z): "Count, like the status line", the default.
  Verdict: stands — answered on itm_4d5483c434b1
- **A2** *assumed*, Level: functionality, posted itm_91937b837c74. A scratch deck shows only its own sessions' usage, "unknown" until one reports. Tradeoff: true account limits hidden on a fresh scratch deck. Rejected: scratch deck reads live limits, own ctx only.
  Answer (user, 2026-12-15T09:11:04Z): "Only its own sessions", the default.
  Verdict: stands — pressed by the user on itm_91937b837c74
- **A3** *assumed*, Level: technical. `entryFor` returns the newest entry in the tab's folder that is the owner's or unowned. Tradeoff: an unregistered session in the same folder with the pilot status line could show if it is newer than the owner's. Rejected: owner only, which reads "unknown" after every `/clear` hand-off until the session restarts.
  Verdict: stands
- **A4** *assumed*, Level: technical. Entries without `dir` (the old folder-keyed shape) are ignored by every new reader. Tradeoff: a session still on an older plugin shows "unknown" on the deck until it restarts. Rejected: reading old entries by folder, which brings E1 back.
  Verdict: stands

## 7. Out of scope

One file per session (case R2); the alert's thresholds and wording; the status line's own layout; claude-meter; the process side of edge cases (itm_968fdd8afead); deck message labels (itm_046068ec32f3).

## 8. Slices

Width 2; longest stem 3. S2 and S3 share no file and run side by side after S1.

| Slice | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- |
| S1 An expired limit disappears from the deck, the line and the alert | 2, 2b, 5 | `hooks/lib/usage-state.js` (new), `hooks/context-usage-statusline.js`, `hooks/context-usage-alert.js`, `deck/usage.mjs`, `hooks/test/usage-state.test.js` (new), `hooks/test/context-usage.test.js`, `deck/test/usage.test.mjs` | – | `pilot:typescript-reviewer` | [S1](slices/S1.md) |
| S2 Each tab shows its own session's context | 1, 1b, 5 | `hooks/lib/usage-state.js`, `hooks/context-usage-statusline.js`, `hooks/context-size-guard.js`, `deck/usage.mjs`, `deck/client.mjs`, `deck/chain.mjs`, `deck/posted-step.mjs`, `deck/testUtils.mjs`, `hooks/test/usage-state.test.js`, `hooks/test/context-size.test.js`, `hooks/test/count-at.test.js`, `deck/test/usage.test.mjs`, `docs/adr/NNNN-status-line-truth.md` (new) | S1 (`usage-state.js`, `deck/usage.mjs`) | `pilot:typescript-reviewer` | [S2](slices/S2.md) |
| S3 A scratch deck has its own usage | 3, 5 | `deck/scratch.mjs`, `deck/test/scratch-usage.test.mjs` (new) | S1 (`statePath`) | `pilot:typescript-reviewer` | [S3](slices/S3.md) |
| S4 The deck shows ctx as a count | 4 | `deck/usage.mjs`, `deck/view/usage.mjs`, `deck/ui/js/usage.mjs`, `deck/rune/src/regions/usage.rs`, `deck/test/view-usage.test.mjs` | S2 (`deck/usage.mjs`, `entryFor`) | `pilot:typescript-reviewer`, `pilot:rust-reviewer` | [S4](slices/S4.md) |

S1 is the walking skeleton: the new seam, read by the writer, the alert hook and the deck, proves the CJS module loads from both sides before the keying moves.

red team: (1) S2 first sketch added a `claude` field through `/api/runs`; `deck/server-routes.mjs` is 795 lines and `deck/store-runs.mjs` 799, so it would fail the line bar; changed to L2. (2) Re-keying the map silently changes the usage log: `readSnapshot` would write session ids into it (ADR 0043 says never); S2 behaviour 5 pins folder keys (L7). (3) The chain's tests seed `{decks: {[repo]: {tokens}}}` (`deck/testUtils.mjs:301`); S2 owns that file so the seeding moves with the key. (4) The guard is at 799 lines: S2 moves its map parsing into `entryFor`, a net shrink; the guard's `snapshotPath` → `statePath` change is S2's too, so S1 does not touch the guard. (5) S4 and S2 both edit `deck/usage.mjs`: serialised (S4 after S2). (6) S4's bands must not need `deck/ui/deck.css` (deck-media's): it reuses the existing band classes.

## 9. Acceptance evidence

1. Two pilot sessions in one folder on this machine: both status lines and both deck tabs each show their own ctx.
2. With a copy of the usage file holding a 5-hour limit past its reset: the deck header reads "unknown" for 5 h, the line has no `ses`, and no alert arrives.
3. A scratch deck beside the live one: its header reads "unknown" until a session it started reports; the live file's mtime does not move.
4. The deck header and Rune read `ctx 173k` where the status line does (A1).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 2, 2b, 5 |
| S2 | planned | – | – | – | S1 | 1, 1b, 5 |
| S3 | planned | – | – | – | S1 | 3, 5 |
| S4 | planned | – | – | – | S2 | 4 |
| status-line-truth | planned | feat/status-line-truth | – | – | S1-S4 | 1-5 |
