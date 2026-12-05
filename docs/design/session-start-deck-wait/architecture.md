# session-start-deck-wait: session start waits for the deck

## Overview

- **What changes**: When a session starts a moment before the deck is up, its two start-up calls to the deck (reading the hand-off, releasing the ticket's background helper) now wait up to 3 s for the deck instead of failing at once.
- **Why**: 25 of 37 C7 lines in `wrapper.log` are a start-up call refused about 2 s before the deck came up (16 reads, 9 releases). Each loses the hand-off notice or the release for that session.
- **What you'll notice**: A fresh session gets its hand-off notice and makes its release even when it raced the deck's start. `wrapper.log` says `deck answered after <ms> ms` when it waited. A session with no deck at all starts about 3 s later than today and logs the same failure line it logs now.
- **Can it be undone**: Two-way door. A revert brings back the instant failure. Nothing stored changes shape.

## 1. Problem

The deck is started by the session's MCP client (`deck/client.mjs` `ensureDaemon`), which races the SessionStart hooks. When the hooks win, the lane's `deck_read` and the mod's `POST /api/started` hit a closed port, log `lane: deck read failed` / `mod: could not release the co-pilot at start`, and give up. The lane's notice is missing and the co-pilot is never released, though the deck answers about 2 s later.

## 2. Spec

Agreed by the user (Yes to itm_66112ea0ea16, sharpened and agreed through main).

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | The lane's start `deck_read` (`hooks/session-handoff.js:540`) retries a refused connection every 250 ms for up to 3 s, then carries on as today. | Test: nothing listens on the port; a stub deck opens on it 2 s in. `run()` returns the lane's notice; `wrapper.log` has no `lane: deck read failed` line. | answered by 2.5 s; 0 failure lines |
| 2 | The mod's start release, `POST /api/started` (`deck/run-look.mjs:388`), retries the same way. | Test: same shape on `look('start')`; the stub records 1 `/api/started` and `look` answers `released`; no `mod: could not release` line. | 1 release received; 0 failure lines |
| 3 | A deck that never comes up fails each call once, with today's line, after the bound, and the start goes on. | Tests with nothing listening: lane `run()` returns null, `look('start')` answers `reported in`; each logs its failure line exactly once. | 1 line each; elapsed ≥ 3000 ms and < 4000 ms |
| 4 | *(implied)* Only a refused connection waits. A timeout, a 401 or a 5xx fails at once with today's line: a deck that is there but slow is not a deck starting. | Test on the seam: an attempt rejecting with a timeout, and one with a refusal then success. | timeout: 1 attempt, < 50 ms; refusal: retried |
| 5 | *(practitioner: SRE, assumed A3)* A start that waited says so, one line: `lane: deck answered after <ms> ms`, `mod: deck answered after <ms> ms`. | The spec 1 and 2 tests read the line. After landing, C7's ECONNREFUSED-at-start count in `wrapper.log` is read against today's 25. | 1 line per waited call; after-bar 0 refusals at start |

## 3. Findings

- Deck start: `deck/client.mjs:240` `ensureDaemon` probes, spawns `deck/daemon.mjs` detached and waits up to `START_TIMEOUT_MS` (10 s, `:68`). It writes no "starting" marker, so a hook cannot tell a deck coming up from no deck: the wait keys on the refusal itself.
- Lane: `hooks/session-handoff.js:534` `run()`; the read at `:540` through `hooks/lib/deck.js:209` `tool()` → `request()` (Node `http`, `REQUEST_TIMEOUT_MS` 1500, refusal as `err.code === 'ECONNREFUSED'`). `hooks/lib/deck.js` is 803 lines, over the 800 limit: nothing is added to it.
- Mod: `deck/run-look.mjs:379` `start()`; the POST at `:388` through `deckFetch` (`fetch`, refusal as `err.cause.code === 'ECONNREFUSED'`). It already imports CommonJS from `hooks/lib/` (`:33-35`). Run by `hooks/handoff-mod.mjs:147` once per session; a look already waits up to 3 s in `cleared` (`SETTLE_MS`, `:285`), so a 3 s look is proven under the host.
- Hook budget: `hooks/hooks.json:55` gives the lane 5 s. Measured today (scratch home, `PILOT_DECK_PORT` dead, then a stub answering empty): the whole hook including Node start takes 116-145 ms dead and 117-157 ms against the stub, 3 runs each. A refused connect on 127.0.0.1 takes 1-9 ms here, so the loop's cost is its interval. Margin: 5000 − 3000 − ~160 ≈ 1.8 s for a deck that answers at the bound; the later reads (`recordFor`, `countAndDue`) each carry the 1.5 s request timeout, so only a deck that answers at the bound and then hangs can overrun, which is the TimeoutError case, out of scope.
- A refused connection sent nothing, so retrying the release POST cannot release twice (spec 4 is also what makes spec 2 safe).
- Tests: `hooks/test/session-handoff.test.js:942` (lane log lines, dead port at `:950`) and `deck/test/run-look.test.mjs:222` (start with no deck, port 1) each gain 3 s; both stub decks are `http.createServer` on port 0 with `PILOT_DECK_PORT`.
- handoff-trace (`feat/handoff-trace`, not landed): edits `run-look.mjs` `turn`/`cleared`/`look` (`:212-330`, `:417-422`) and `run-look.test.mjs` at `:19` and `:590+`; nothing in `start()` or the start tests (`:209-231`). No shared seam: no chain.

**Seams**

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Start wait (`hooks/lib/deck-wait.js`, new) | `whileRefused(attempt, opts?) → { value, waitedMs }`; `refused(err)` | the refusal test over both error shapes (http `code`, fetch `cause.code`), the 250 ms poll, the 3 s bound; two callers, two transports | in-process (clock and sleep injectable) |
| Lane (`hooks/session-handoff.js`) | `run(input)` | unchanged; its start read goes through the start wait | local-substitutable (stub deck on a port) |
| Look (`deck/run-look.mjs`) | `look('start', args, deps)` | unchanged; its release goes through the start wait | local-substitutable (stub deck on a port) |

Deletion test: deleting `whileRefused` puts the bound, interval and two-shape refusal test back in two callers in two module systems, so it earns its keep. `hooks/lib/deck.js` `request()` stays as is: folding the wait into it would slow every hook on a dead deck.

## 4. Ubiquitous language

- **Start wait**: the bounded retry of a refused start-up call, `whileRefused`.
- **Refused**: a connection the port turned away (`ECONNREFUSED`); nothing was sent.
- **Bound**: 3000 ms from the first attempt; no attempt starts after it.
- **Start-up call**: the lane's first `deck_read` or the mod's `/api/started`; no other deck call waits.

## 5. Locked decisions

- **L1** Grilling depth is forks (itm_0f8d4f01e465): only a decision whose paths fork goes to the user; the rest stand assumed for the pilot's verdicts.
- **L2** Only a refusal waits (spec 4). Rejected: retrying timeouts too (a 1.5 s attempt would blow the 5 s hook budget, and a retried POST that may have been received could release twice).
- **L3** Only the two start-up calls wait. Rejected: a wait inside `hooks/lib/deck.js` `request()` (every PostToolUse hook would stall 3 s on a dead deck; the file is over its line limit).
- **L4** Today's failure lines stay word for word (spec 3), so `deck/stopper-logs.mjs:136` and the stoppers ticket itm_8a5dbccb5efc keep matching them.
- **L5** No chain on handoff-trace: disjoint functions and test regions (§3).
- **L6** Nothing a Gate 1 sign-off needs lives only in a slice file.
- The run's ADR is `docs/adr/NNNN-session-start-deck-wait.md`, numbered at landing.

## 6. Assumed decisions

- **A1** The wait lives in one new module, `hooks/lib/deck-wait.js`, that both callers wrap. Tradeoff: a new file for ~30 lines. Rejected: inside `request()` (L3); two copies (bound drifts).
  Verdict: stands — deck.js is past its 800-line limit and no queued ticket adds a third caller
- **A2** Bound 3 s, poll 250 ms, constants in `deck-wait.js`, not injected into `run()`. Tradeoff: spec 3's tests and the two existing dead-port tests sit out the real 3 s (~12 s of test time, files run in parallel). Rejected: an env override (a knob users could set) and a shorter bound (the observed gap is ~2 s; 3 s leaves 1 s of slack and 1.8 s of hook budget).
  Verdict: stands — no queued ticket needs the bound configurable
- **A3** Spec 5's `deck answered after <ms> ms` line on a waited call. Tradeoff: one more log line shape. Rejected: silence (the after-bar could not be read).
  Verdict: stands — the stoppers reasons ticket itm_8a5dbccb5efc counts these lines
- **A4** Every deckless start pays the 3 s once in the lane and once in the mod (in parallel). Tradeoff: a session whose deck failed to start starts ~3 s later. Rejected: a "deck starting" marker from `ensureDaemon` (the hooks can run before the client has probed, so the marker can be absent when the deck is coming).
  Verdict: stands — 3 s on a deckless start sits inside the 5 s hook budget with 1.8 s spare

## 7. Out of scope

- The 12 five-second TimeoutErrors in C7 (handoff-trace's).
- Any other hook's deck call, and `pilot` CLI calls.
- Making `ensureDaemon` start the deck sooner.

## 8. Slices

Width 1; longest stem 1

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | A session that races the deck's start still gets its notice and release | 1, 2, 3, 4, 5 | `hooks/lib/deck-wait.js` (new), `hooks/test/deck-wait.test.js` (new), `hooks/session-handoff.js`, `hooks/test/session-handoff.test.js`, `deck/run-look.mjs`, `deck/test/run-look.test.mjs`, `docs/adr/NNNN-session-start-deck-wait.md` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |

red team: attacked S1's first behaviour against `run-look.test.mjs` (a new import at its top would collide with handoff-trace's `:19` hunk, so the slice adds none; `http` is already imported), against the 5 s hook budget (measured, §3), against a double release (L2), and against `stopper-logs.mjs` matching the lines (L4). Change made: tests for spec 2-3 sit beside the start tests at `:209-231`, not at the file's end where handoff-trace appends.

## 9. Acceptance evidence

1. Start a session with the deck stopped: the hand-off notice appears and `wrapper.log` reads `lane: deck answered after <ms> ms` and `mod: deck answered after <ms> ms`, no failure line (spec 1, 2, 5).
2. The deck release: the co-pilot row is released on the deck page (spec 2).
3. With the deck kept down: each failure line once, ~3 s after start, and the session works (spec 3).
4. The suite: `node --test hooks/test/deck-wait.test.js hooks/test/session-handoff.test.js deck/test/run-look.test.mjs` green (spec 1-4).
5. After landing: C7 ECONNREFUSED-at-start lines in `wrapper.log` fall from 25 to 0 (spec 5).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1-5 |
| session start waits for the deck | planned | feat/session-start-deck-wait | – | – | S1 | 1-5 |
