# Hand-off mod says why it did nothing

Ticket `itm_9fa427b84f51` · slug `handoff-mod-reasons` · base `hazzardrust-pilot` at 7906c32 (`pilot base`; CI red
there on all three OSes, not chased) · design branch `design/handoff-mod-reasons` · thread `itm_752e95f1b5e7`

## Overview

- **What changes**: When a posted hand-off does not clear the session, the log now says why in one line. A deck that answers slowly once no longer gets reported as down.
- **Why**: Two hand-offs on 2026-11-30 posted and did nothing, and no line anywhere said why. The "deck is not answering" warning also fired while the deck was fine.
- **What you'll notice**: A `mod: no clear …` or `mod: look failed …` line in `~/.claude/pilot/wrapper.log` after a hand-off that stays put, and fewer false "deck is down" warnings.
- **Can it be undone**: Two-way: log lines and a notice rule only, no stored data changes; a revert restores today's behaviour.

## 1. Problem

The user: "can we figure out why the hand-off wasnt working before?" Hand-offs `itm_9789fd46f239` (posted 08:06Z)
and `itm_729a7fea0c65` (08:10Z) were posted and the session was not cleared. `wrapper.log` has no `mod:` line for
either. The cause is unproven. This run makes the next failure explain itself and stops one false alarm.

## 2. Spec

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | A `turn` look that answers `none` after the posted check logs `mod: no clear <pid> (<why>)`: cooldown, closed, superseded, already picked up, already cleared | `deck/test/run-look.test.mjs` drives each reason against a scratch HOME and reads `wrapper.log` | 5 reasons, exactly 1 line each |
| 2 | A `turn` look whose deck read throws logs `mod: no clear <pid> (the deck did not answer: <name or code> after <ms> ms)` | a test on a stub deck that holds the read 3 s | 1 line, ms ≥ 1500. *practitioner: an SRE wants elapsed time beside the timeout* |
| 3 | "This session posted no hand-off" is logged only when another pid wrote a posted stamp under 60 min ago, naming both pids | 2 tests: no fresh foreign stamp → 0 lines; one → 1 line | *assumed A1* |
| 4 | A `turn` or `cleared` look the mod gets back as null (non-zero exit, no JSON line, `process.run` threw) runs `failed --op <op> --why exited\|unparsed\|threw`, which logs `mod: look failed <op> (<why>)` | `hooks/test/handoff-mod.test.mjs` with the mod-host fake, plus a run-look test of the op | 3 cases, 1 extra `process.run` each with that argv; 1 line each |
| 5 | A deck read that times out (`ETIMEDOUT`) is *slow*. The first slow read says nothing, a second one in a row says the deck is down, and any answered read resets the count | `hooks/test/inbox.test.js` against a stub deck that delays 2 s | 1 call → empty output; 2 calls → the notice once |
| 6 | A refused port or any other failure (401, not JSON, too big) is still down at once | the existing tests `a deck that is not answering…` and `deck-client.test.js` kinds pass unchanged | 0 edited assertions |
| 7 | found: the Stop gate (`hooks/stop-gate.js`) applies the same slow-or-down rule through the same function | a Stop test with one slow read → `null`, no notice | 1 test |
| 8 | The cause of the two failures stays open apart from what spec 9 fixes | the run report names the candidates (§7) as open | no code or text claims more than spec 9 |
| 9 | A `turn` look on a deck that takes 3 s to answer still answers `clear` | `deck/test/run-look.test.mjs` against a stub deck holding `deck_read` 3 s | `clear` within 5 s; a 6 s hold still gives `none` with its line. *assumed A2* |

## 3. Findings

- `deck/run-look.mjs:202-215` `turn()`: six `none(...)` returns, none logged. `main()` `:403-407` turns any throw into
  `none('the deck did not answer …')`, also unlogged. Reads have a 1.5 s deadline (`REQUEST_TIMEOUT_MS`, `:49`).
- `hooks/handoff-mod.mjs:39-48` `look()`: a failed look becomes `null` silently. The mod may import nothing of Node's
  (`:13`), so it can only log through a look op (ADR 0183 L1). The argv carries only literals and checked ids (A4).
- `hooks/lib/wrapper-log.js` `log()` is the one writer: control characters are stripped, lines capped at 300 chars,
  the file rotated at 512 KB.
- `hooks/lib/deck.js:146-148`: a request timeout is a plain `Error` with no `code`. `inbox-alert.js:233-235` and
  `stop-gate.js:342-343` each call their own `deckIsDown`, both on one per-session `deckDownClaim`.
- Evidence on the cause (raw material, read-only): `claims/posted-12540.stamp` still holds `itm_729a7fea0c65`,
  `mod-12540.stamp` shows the mod reported in that session, and there is no `clear-typed-` claim for either id. So
  `turn` never reached its claim. `wrapper.log` 05:01Z: `could not release … aborted due to timeout`, so the 1.5 s
  deadline fired that day. The deck measured 2.2-11.3 s on `/health` at 13:20Z during this design.
- Overlap: `feat/deck-ui-keyboard-speed` (itm_5af1c841b6bc) and `feat/deck-view-worker` (itm_8c7c61aa0bd5) change
  none of the files owned here (`git diff --stat <base>...<branch> -- <files>` empty).

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| `look` / `main` (`deck/run-look.mjs`) | `look(op, args, deps) → Outcome`; `main(argv, { out }) → exit code`; ops `start turn cleared unstarted wake failed` | the no-clear log line, the new `failed` op | local-substitutable (fs, stub deck port) |
| the mod (`hooks/handoff-mod.mjs`) | `register(on)` over the host's `$` | – (adapter: failed look → `failed` look) | in-process (mod-host fake) |
| `deckDown` (`hooks/lib/deck.js`) | `deckDown(sessionId, err) → boolean` | the two hooks' claim checks and the new slow count | local-substitutable (claim files) |

Deletion test: removing `deckDown` would put the slow count back into both hooks, twice. It earns its keep.

## 4. Ubiquitous language

- **No clear**: a `turn` look that answered `none`; its line is `mod: no clear <pid> (<why>)`.
- **Failed look**: a look the mod got back as `null`; logged by the `failed` op.
- **Slow read**: a deck request that hit its 1.5 s timeout; only a second one in a row counts as down.
- **Down**: refused, or slow twice in a row; said once per session.

## 5. Locked decisions

- **L1 Logged from the look, never the mod.** The mod cannot write files (no Node imports), so it reports a failed look
  by running the `failed` op with a fixed `--why` literal. Rejected: a host log API, which does not exist here.
- **L2 Only one-shot ops log a failed look** (`turn`, `cleared`). `wake` polls every 30 s and would flood the log.
  Rejected: every op.
- **L3 The slow count is a claim file** `<session>-deck-slow`, taken on the first slow read and dropped on any answer,
  shared by both hooks through `deckDown`. Rejected: a health re-probe in the hook, which adds up to 1.5 s to a tool
  call and meets the same stall.
- **L4 Only a timeout is slow.** `deck.js` marks it `code: 'ETIMEDOUT'`, the code Node uses. Anything else is down at once,
  as today. Rejected: treating every failure as slow, which would hide a dead port.
- **L5 Only `turn`'s read deadline moves, and only if A2 keeps S3.** The hooks' 1.5 s and the other looks' 1.5 s stay.
- ADR NNNN `docs/adr/NNNN-handoff-mod-reasons.md` records L1-L4; the landing numbers it.

## 6. Assumed decisions

- **A1 When "posted no hand-off" is logged.** Default: only when a foreign `posted-*.stamp` under 60 min old exists,
  naming both pids. Tradeoff: a pid mismatch over 60 min after posting stays silent. Rejected: always (one line per
  turn in every session), never (hides the pid-mismatch candidate). Asked on `itm_e2c47591a503`; unanswered, the
  deck closed it on the default after 20 min. Still assumed, not the user's word.
  Verdict: stands — logging it on every turn would bury the one line the ticket wants; the foreign-stamp case is the only one that explains a missed clear
- **A2 Also fix the probable cause** (`itm_0596a322d4a8`, held by the pilot). Default: "Fix it too", slice S3. `turn`'s
  deck read gets a 5 s deadline in place of 1.5 s. Tradeoff: on a dead or stalled deck, a turn end can keep a
  `node` look alive up to 5 s (the host's `process.run` timeout is unproven, ADR 0234). Rejected: a retry loop,
  which doubles the requests to a stalled deck. If the answer is "log only", S3 and spec 9 are dropped.
  Verdict: stands — deck default, not the user's word, and it widens the ticket's line 3; S3 is droppable at Gate 1 without touching S1 or S2
- **A3 QA environment** (`itm_4b05d630fe6d`, held by the pilot). Default: node tests plus CLI runs against a scratch
  HOME and a stub deck on a scratch `PILOT_DECK_PORT`; no live hand-off on the user's session. Tradeoff: the real
  host's `$.process.run` is never exercised. Rejected: a live hand-off, which clears a real session.
  Verdict: stands — no migrations; a stub deck reproduces slow and refused reads without firing a hand-off on the live session
- red team: attacked S1's first behaviour against `main()`. The catch has no op-agnostic elapsed time, so S1 times
  the call in `main`. Attacked `handoff-mod.test.mjs:60`, which asserts `['process.run']` for a non-zero exit; S1 owns
  that file and updates the row to two calls. Attacked S2 against `deck-client.test.js`'s "never answers" stop case:
  it already tolerates `null`, so no assertion moves. Attacked shared files: S1 and S2 share none and no seam.

## 7. Out of scope

Proving why the two hand-offs did not clear. Open candidates: (a) `turn`'s deck read timed out at 1.5 s while the
deck took 2-5 s, which S3 addresses if A2 keeps it; (b) the main turn that posted never completed, so `turn.complete`
never fired. Out of scope: any timeout other than `turn`'s read, and cleaning stale `posted-*.stamp` files.

## 8. Slices

Width 2; longest stem 2

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | A hand-off that does not clear leaves a line saying why | 1, 2, 3, 4, 8 | `deck/run-look.mjs`, `hooks/handoff-mod.mjs`, `deck/test/run-look.test.mjs`, `hooks/test/handoff-mod.test.mjs`, `docs/adr/NNNN-handoff-mod-reasons.md` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |
| S2 | One slow deck read is not a deck that is down | 5, 6, 7 | `hooks/lib/deck.js`, `hooks/inbox-alert.js`, `hooks/stop-gate.js`, `hooks/test/inbox.test.js`, `hooks/test/deck-client.test.js` | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S2](slices/S2.md) |
| S3 | A hand-off clears on a deck that takes 3 s | 9 | `deck/run-look.mjs`, `deck/test/run-look.test.mjs` | S1 (`deck/run-look.mjs`) | `pilot:typescript-reviewer` | [S3](slices/S3.md) |

S1 is the walking skeleton: one no-clear reason from `turn` to a `wrapper.log` line.

## 9. Acceptance evidence

In the order the user meets it: a scratch-HOME `node deck/run-look.mjs turn` with a posted stamp and a stub deck
that holds 3 s prints `none` and leaves one `mod: no clear` line with the elapsed ms (spec 2). Each other reason
leaves its line (1, 3). The mod-host fake shows a failed look followed by one `failed` look (4). Against a 2 s
stub deck, a tool call says nothing, the next says the deck is down once (5), the Stop gate stays silent on one
slow read (7), and a stopped deck is down at once (6). The report lists the candidates as open (8).
QA environment: node tests plus CLI runs against a scratch HOME and a stub deck on a scratch `PILOT_DECK_PORT`;
no live hand-off on the user's session.

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1, 2, 3, 4, 8 |
| S2 | planned | – | – | – | – | 5, 6, 7 |
| S3 | planned | – | – | – | S1 | 9 |
| Hand-off mod says why | planned | feat/handoff-mod-reasons | – | – | S1, S2, S3 | 1-9 |
