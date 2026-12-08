# resume-handed-needs: a resuming pilot is handed what it needs

Ticket `itm_49cf6d73f2e1` (merged: none, `itm_f98074ec6eac`) · base `hazzardrust-pilot` (60573486, lost-reply-recovered landed) ·
ADR NNNN · after `itm_dc8b67e26cd8` (smaller-start-prompt) for S4 only

## Overview

- **What changes**: A new pilot session is told about a reply you typed that the last session took and never answered, with your words quoted whole. It is told which open threads its first read left out. A long thread, or one a crew agent owns, arrives as three lines with your last words quoted.
- **Why**: "important information could be hiding in thread conversations, and picking up a hand-off may miss this". The start was cut (45c48ef2, d4dade1e); a reply the old session took now reads "the pilot has it" and nothing hands it on.
- **What you'll notice**: After a `/clear`, the pilot answers the reply you left instead of asking again. On a deck with nothing waiting, nothing changes.
- **Can it be undone**: Yes, by a revert. Nothing stored changes shape; `/api/record` gains fields old readers ignore.

## 1. Problem

The user: "pilot now has a reduced context, which taken literally mean it might not know about useful information … important information could be hiding in thread conversations". A reply delivered to a session that then ended reads `the pilot has it` (`deck/items.mjs:797`), is not `owed` (`deck/owed.mjs:47` takes chat and user threads only) and not in the first-turn read list (`agents/pilot.md:17-19`). Open threads past the newest 20 vanish with no word; a crew-owned or long thread is unseen unless asked for.

## 2. Spec

Accepted as sharpened by the pilot (relay of 2026-12-06); line 3's gist is A1, open.

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | A user reply delivered to a pilot session that ended unanswered (open, non-record, pilot-owned thread reading `the pilot has it`) is served in `/api/record` `owed` as `held`, and the next session's start names the thread and quotes the reply verbatim. | `deck/test/owed.test.mjs`: a delivered reply on a pilot question → one `held` row, red before. `hooks/test/held-reply.test.js` on a real daemon (test port): reply handed by a pilot `deck_read`, then the hook's `additionalContext` holds the id and the 900-char text byte-equal. QA: one hand-off on a scratch deck. | 1 row; text whole up to 1200 chars |
| 2 | *(implied)* An `unanswered` user-thread or chat line is quoted up to 1200 chars, not cut at 120. | `owed.test.mjs`: a 600-char reply arrives whole, newlines kept as `\n` in the JSON quote. | 600 of 600 chars |
| 3 | The pilot's first turn reads by id every thread reading `the pilot has it`. | `scripts/test/first-turn-reads.test.mjs` reads the line; the pilot part stays under smaller-start-prompt's pin (22769). | 1 phrase; pin green |
| 4 | Each open thread of the directory that holds a user message, is not owed, and is crew-owned or longer than 5 messages reaches the start as a digest of at most 3 lines: header, the user's last words verbatim, a gist line (A1). At most 10; the rest by id. | `deck/test/digest.test.mjs` on a fixture thread: ≤ 3 lines, line 2 byte-equal to the last user reply (≤ 300 chars); 12 qualifying → 10 digests + 2 ids. Live store recount of start chars with and without. | ≤ 3 lines each; ≤ 6,600 chars all |
| 5 | A capped open read says what it left out: `leftOut: { count, ids }` on `deck_read` and on the start's open-thread list, which is this directory's, not the machine's newest 20. | `deck/test/left-out.test.mjs`: 25 open → 20 shown, `leftOut.count` 5 with their ids; red before. `hooks/test/start-digest.test.js`: the record's `openThreads` match the deck's for this repo. | 5 of 5 ids |
| 6 | A quiet deck (≤ 20 open, nothing owed, held or digested) hands a resuming session no more start text than today. | `hooks/test/start-quiet.test.js`: hook output byte-identical to a golden captured before S1; brief read has no `leftOut` key. QA: `node scripts/measure-start.mjs --transcript` on a quiet scratch deck, before and after. | 0 chars added |
| 7 | practitioner: incident reviewer: the loss is sized from the store, not assumed. | `node docs/design/resume-handed-needs/recount.mjs <deck.json>`: user replies delivered to the pilot with no later pilot message, open and closed, quoted in the ADR. | one command, its counts |

## 3. Findings

- `hooks/session-handoff.js` (729/800 lines): SessionStart lane. Reads `deck_read {open, limit 20, messages: 'all'}` machine-wide (`:545`), no `repo`, so it hands nothing over; `openThreads` (`:493`) is derived from that read, so a busy machine drops this directory's threads. Owed block `owedNotice` (`:458`) clips each line to 200; its own `OWED_WHY` copy (`:448`, CommonJS).
- `deck/owed.mjs`: `owedThreadsOf`, chat/user threads only, `oneLine` collapses whitespace and cuts at 120 (yellow-lane A3). Served by `deck/record-answer.mjs:39`. Consumers: `deck/wait.mjs:178` (clips to its own limit), `scripts/handoff.mjs:135` (`unanswered` refuses a hand-off, every other why rides the item, ADR 0144).
- `deck/items.mjs:784` `threadState`: `the pilot has it` = last message the user's, delivered or picked up, owner pilot. Records (`report`, `steps`) read past user words.
- `deck/read.mjs`: `pick` (open, `REPORT_CAP` 3, newest `limit`), `briefLine`. `deck/server-tools.mjs:69` clamps the pilot's open read to 20 with `capped`; `:423` brief return (758/800 lines).
- `deck/items-answer.mjs` `answeredBy`, `hooks/reply-recall.js` (lost-reply-recovered, landed 60573486): crew replies at the crew's next tool call. Not rebuilt (L7).
- Live store, 2026-12-06: 163 open, 125 in this repo, 102 of them reports. Non-report open 23 → 3 dropped silently by the pilot's read. Held now: 0. Digest candidates: 1 (chat `itm_0bfcf27836de`, 375 messages, 142k chars).
- Haiku: a hook has 5 s (`hooks/hooks.json`) and a nested `claude -p` runs SessionStart hooks itself, this lane among them. Docs: a subagent "still draw[s] on your usage" (code.claude.com/docs/en/costs); `claude -p` billing under Pro/Max is not stated (headless, costs, support 11145838).
- Overlap: smaller-start-prompt (S12-S14 left) moves `agents/pilot.md` and edits 4 lines of `session-handoff.js`, 2 of `server-tools.mjs`; `feat/handoff-trace` (parked red) adds 10 to `server-tools.mjs`.

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Owed (`deck/owed.mjs`) | `owedThreadsOf(items, repo, coPilot?) -> [{id, line, why}]`; `OWED_WHY` gains `held` | the held test; the verbatim quote rule for user words | in-process |
| Open window (`deck/read.mjs`) | `openWindow(items, limit) -> { items, leftOut?: { count, ids } }` | `pick`'s open branch, shared by `deck_read` and the record | in-process |
| Digest (`deck/digest.mjs`, new) | `digestsOf(items, repo, owed) -> { digests: [{id, head, said, gist}], more: ids }` | which threads, the 3 lines, the 10 cap | in-process |
| Record answer (`deck/record-answer.mjs`) | `recordAnswer(query)` gains `openThreads`, `digests` | the hook's own derivation of open threads | local-substitutable (temp store) |
| Start lane (`hooks/session-handoff.js` + `hooks/lib/start-digest.js`, new) | `run(input)`; `digestNotice(digests) -> string \| null` | fenced rendering of held, digests, left out | remote but owned (deck on a test port) |

Deletion test: `digest.mjs` deleted puts the selection in a CommonJS hook that cannot import `items.mjs`: earns its place. `openWindow` deleted leaves two copies of `pick`'s cap (the bug's shape). `start-digest.js` exists to keep the lane under the 800-line bar. No fold slice: each seam is created in the slice that uses it.

## 4. Ubiquitous language

- **Held reply**: a user reply delivered to a pilot session, unanswered, on an open pilot-owned thread; `owed` why `held`.
- **Owed block**: the fenced list of owed threads in a session's start.
- **Digest**: the ≤ 3-line start entry of a long or crew-owned thread.
- **Left out**: open threads a capped read did not return, by count and id.
- **Quiet deck**: ≤ 20 open, nothing owed, held or digested.

## 5. Locked decisions

- **L1** Spec 1-7 as above (pilot, 2026-12-06), line 4's gist pending A1.
- **L2** A held reply is `threadState === 'the pilot has it'` on an open, non-record thread of the repo; chat and user threads keep `unanswered`. Rejected: `answeredBy` (nothing follows the last message, so it adds nothing).
- **L3** `held` never refuses a hand-off and stays out of its item (ADR 0144 amended): a full-context pilot must still hand off; the next start's owed block quotes it. Rejected: refuse like `unanswered`; a quoted row in the item body (assumed: deck default, itm_c5e9575923dc).
- **L4** The user's words are quoted, never collapsed: JSON-quoted inside the owed fence, ≤ 1200 chars (`BODY_CLIP`), then `[…clipped, read <id>]`. Rejected: 120-char one-liner (yellow-lane A3, amended).
- **L5** The daemon computes held, digests and the open list and serves them on `/api/record`; the hook only renders (ADR 0144's pattern). Rejected: the hook deriving them.
- **L6** Left out counts non-report open threads past the limit; ids capped at 20; reports past `REPORT_CAP` are records, not counted.
- **L7** Crew-owned replies stay `reply-recall.js`'s (lost-reply-recovered); this run only digests crew threads.
- **L8** Nothing a Gate 1 sign-off needs lives only in a slice file.
- **L9** The run's ADR is `docs/adr/NNNN-resume-handed-needs.md`, amending 0144.

## 6. Assumed decisions

- **A1** The digest's gist line is deterministic: the newest agent message's first line, ≤ 160 chars. Trade: no reading of a thread's middle at start; a Haiku explorer on demand covers it. Rejected: Haiku at the pilot's first turn per digest thread (a spawn per resume, 20-60 s, untestable line); Haiku in the hook (5 s timeout, nested SessionStart). Asked: `itm_c6a7c3e1b1bb`.
  Verdict: stands — assumed: Deterministic, itm_c6a7c3e1b1bb open
- **A2** Planned on `hazzardrust-pilot`, smaller-start-prompt a named dependency: only S4 (`agents/pilot.md`, its start pin) waits for its landing, then `feat/resume-handed-needs` merges the base. Trade: S4 waits. Rejected: planning on `feat/smaller-start-prompt` (S12-S14 still move `pilot.md`; a re-cut there re-cuts this).
  Verdict: stands — smaller-start-prompt is 3 slices from done and still moves pilot.md; only S4 waits on its landing
- **A3** `held` is a new owed word. Trade: one more entry in `OWED_WHY` and the hook's copy. Rejected: reusing `unanswered`, which refuses a hand-off (L3).
  Verdict: stands — no queued ticket reuses the owed why list; a new word keeps wait and handoff filters exact
- red team: the start's `openThreads` must stay byte-identical on a quiet deck: S3 serves the same ids in the same order as today's derivation (non-chat, this repo, `REPORT_CAP`, newest 20), pinned by spec 6's golden, which S1 records before any change.
- red team: `session-handoff.js` is at 729/800: S1 adds ≤ 15 lines; S3 renders in `hooks/lib/start-digest.js` and wires ≤ 10.
- red team: an owed digest duplicate: a thread in `owed` is never digested (S3 takes `owed` as input).

## 7. Out of scope

Ticket bodies past 1200 chars: marked `bodyClipped` with their length, read whole by id. The hook's machine-wide read for the hand-off item (its silence past 20 newer threads is documented, `:93-103`). Crew-reply recall (lost-reply-recovered). The deck UI.

## 8. Slices

Width 2; longest stem 3

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | A held reply reaches the next session | 1, 2, 6, 7 | `deck/owed.mjs`, `hooks/session-handoff.js`, `deck/test/owed.test.mjs`, `hooks/test/held-reply.test.js` (new), `hooks/test/start-quiet.test.js` (new), `hooks/test/session-handoff.test.js`, `docs/design/resume-handed-needs/recount.mjs` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |
| S2 | A capped read names what it left out | 5 | `deck/read.mjs`, `deck/server-tools.mjs`, `deck/test/left-out.test.mjs` (new) | – | `pilot:typescript-reviewer` | [S2](slices/S2.md) |
| S3 | The start digests long and crew threads and lists this directory's open ones | 4, 5 | `deck/digest.mjs` (new), `deck/record-answer.mjs`, `hooks/lib/start-digest.js` (new), `hooks/session-handoff.js`, `deck/test/digest.test.mjs` (new), `deck/test/record-answer.test.mjs`, `hooks/test/start-digest.test.js` (new) | S1 (`hooks/session-handoff.js`), S2 (`openWindow`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S3](slices/S3.md) |
| S4 | The first turn reads held threads | 3, 6 | `agents/pilot.md`, `scripts/test/first-turn-reads.test.mjs`, `docs/adr/NNNN-resume-handed-needs.md` (new), `docs/adr/0144-a-hand-off-carries-every-owed-user-thread.md` | S3 (spec 6's measure over every block), smaller-start-prompt landed (`agents/pilot.md`, start pin) | `pilot:security-reviewer` | [S4](slices/S4.md) |

S1 is the walking skeleton: store → `/api/record` → hook → the fresh session's context, on the one loss the ticket names.

## 9. Acceptance evidence

1. On a scratch deck: a pilot session takes a reply and ends; after `/clear` the new session's start quotes it whole under `held` (spec 1).
2. A 600-char chat reply arrives whole in the owed block (spec 2).
3. With 12 long or crew threads: 10 digests of ≤ 3 lines, your last words byte-equal, 2 by id (spec 4).
4. 25 open threads: the first read says 5 left out, by id (spec 5).
5. A quiet scratch deck: `measure-start --transcript` equal before and after; hook output byte-identical (spec 6).
6. The pilot's first turn reads the held thread by id (spec 3).
7. The recount's counts in the ADR (spec 7).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1, 2, 6, 7 |
| S2 | planned | – | – | – | – | 5 |
| S3 | planned | – | – | – | S1, S2 | 4, 5 |
| S4 | planned | – | – | – | S3, smaller-start-prompt | 3, 6 |
| resume-handed-needs | planned | feat/resume-handed-needs | – | – | S1-S4 | 1-7 |
