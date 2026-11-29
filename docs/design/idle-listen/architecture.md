# idle-listen: an idle pilot keeps listening an hour, then lets go and is woken by the deck

Feature `idle-listen` · ticket `itm_02b157d11b64` · branch `design/idle-listen` from `origin/hazzardrust-pilot` 67bcc807 ·
merge: none (`itm_9bcbb2b10648`) · grilling depth: forks (`itm_3907729852f1`) · spec 1-6 confirmed by main · builds on ADR 0183 (the hand-off mod), 0144 (owed threads), 0208 (hand-off trace)

## Overview

- **What changes**: An idle pilot keeps its deck listener up for an hour, held by the Stop gate if it forgets. Then it clears its context. The next deck reply that would have woken the listener starts a fresh context in the same terminal.
- **Why**: "keep listening for maybe an hour, and then after that ... let go of the current context, and if any action on the deck would trigger the listener, it starts up a new context." A chat message after a landing sat unanswered until the user typed.
- **What you'll notice**: A chat message after a landing is answered within 2 min. After an idle hour, one is answered by a fresh context within 90 s, nobody typing.
- **Can it be undone**: Yes, by reverting the feature PR. The deck starts no process, and no stored record is rewritten.

## 1. Problem

The user: "keep listening for maybe an hour, and then after that it goes into a state where we let go of the
current context, and if any action on the deck would trigger the listener, it starts up a new context." What
happened: after a landing, with no run live, the pilot's listener (`pilot wait`, which exits on a reply or after 50
minutes) was not restarted. A chat message on the deck then sat unanswered until the user typed in the terminal.

## 2. Spec

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | While the repository is **idle** (see §4) and under the **idle limit**, the pilot keeps one `pilot wait` up and restarts it on every exit. Each wait's deadline is the sooner of 50 min and the **let-go time**. | A chat message 30 min after a landing is answered with no terminal input. `deck/test/listen-idle.test.mjs` and a wait test read the deadline off `/api/record`'s `idle`. | Answered within 2 min of sending |
| 2 | The Stop gate holds an idle pilot whose repository has no pilot wait parked before the let-go time, with "start one background `pilot wait`". *(implied: today nothing notices a missing wait)* | A stop-gate test blocks with no parked wait, passes with one, and passes after the let-go time. | 1 block, 2 passes |
| 3 | At the let-go time the wait prints `LET GO after <n> idle minutes`. The pilot then runs `pilot handoff --idle`, which posts an idle hand-off whose body is the record a new context starts from, every owed thread included (ADR 0144). It refuses while a run is live or before the let-go time. | A wait test with a 2-minute limit prints the line. A handoff test shows the posted body naming the open threads, and both refusals. | Line printed by minute 3 |
| 4 | Let go: at that turn's end the mod clears the session and submits nothing. The SessionStart lane does not pick the idle hand-off up. | A mod test with a fake host: 1 clear, 0 submits. A lane test: no notice for an un-woken idle hand-off. `handoff-trace.jsonl` holds a `letgo` row. *practitioner: an SRE running scale-to-zero workers: the worker goes but the listener stays* | ctx under 5% after the clear |
| 5 | Wake: after the let-go, the first reply that would have woken the pilot's wait (the same owner rule as `deck_wait`, left untaken) makes the mod run the normal hand-off: a clear, the lane's pickup and the fixed prompt. The fresh context's own wait takes the reply and answers it. | A chat message after the let-go is answered by a fresh context with no terminal input. The trace shows `letgo`, then `woken`, then `submitted` for one id. *practitioner: the same SRE measures wake latency from the trace, not from a feeling* | Answered within 90 s |
| 6 | An action while a context is live starts no second one. The mod looks for a wake only while it has let go. A wake is claimed once, and only by the session that posted the idle hand-off. | Test: a reply inside the hour reaches the live wait and there are 0 wakes. Two polls over one reply make 1 wake. | 0 and 1 |
| 7 | A prompt the user types into a let-go session ends the let-go: the polling stops, and the idle hand-off is resolved "taken by a typed prompt". *(implied)* | A mod test: a `turn.start` while let go leaves 0 timers, and the look resolves the item. | 0 timers |

Cannot mean here: a terminal the user has closed is not restarted, because the daemon starts no headless session
(ADR 0039). The tab's Start button stays the way to start one (ADR 0050). This is subject to A1.

## 3. Findings

- **The listener.** `deck/wait.mjs`: `DEFAULT_TIMEOUT_MINUTES = 50` (:55). It prints `NO REPLY after <n> minutes` (:286). It reads
  `/api/record` for `lanes.refusal` (:251-265), pilot kind only. Nothing in the code restarts it. The restart is
  prose in `agents/pilot.md:59-70`, scoped to "an item you posted is unanswered or a run is live". So after a
  landing with nothing open, no rule asks for a wait. This is the reported miss.
- **What wakes it.** `deck_wait` in `deck/server-tools.mjs:625-672` hears a reply that passes `forWaiter`, `fresh`
  and `owned` (`ownerFilter`, `deck/store-runs.mjs:122-143`) and takes it with `markDelivered`. The candidates
  come from `repliesSince` (`deck/store-runs.mjs:95-105`): only messages count, and the chat is an item.
- **Who is listening.** `holdWait`/`heldWaits` (`deck/agents.mjs:248,263`) is a per-repo, per-kind map of parked
  waits, already served to the tab (`deck/server-routes.mjs:154`). The daemon stores no session id. Run liveness is
  the session's pid (`deck/runs.mjs:168`).
- **The Stop gate** (`hooks/stop-gate.js`) never checks for a running wait. It blocks on answered threads, a held
  hand-off, the lane refusal (:337-341) and an unanswered pilot item past `HOLD_MS`.
- **The hand-off.** `pilot handoff` (`scripts/handoff.mjs`) posts a `handoff` item with owed threads (:182-191).
  It stamps `claims/posted-<pid>.stamp` (:199). It refuses with no record and no yellow ticket (:178). The mod
  (`hooks/handoff-mod.mjs`, 119 lines) asks the look (`deck/run-look.mjs`) for `turn` at the main session's
  `turn.complete`, clears, asks `cleared`, which waits up to 3 s for the lane's marker (:242-262), and submits the
  fixed `PROMPT`. The fake host already offers `$.clock.every` (`hooks/test/handoff-mod.test.mjs:59`).
- **No exit exists.** `$.command.run({ command: 'exit' })` is refused, and `$` has no call that ends a session
  (handoff-mod §3 probe, ADR 0183 A8). So letting go can only be a clear.
- **Mod timers fire while idle.** handoff-mod S3's live check required a timer look within 30 s while idle, and it
  shipped (its hold timers were later deleted by handoff-no-wait S3).
- **The deck starts no session** but a visible Start window on a user press (`deck/session.mjs:114-146`, ADR
  0039/0050). The user's deck stays up while a `claude` process exists (ADR 0136). A let-go session is one, so the
  deck stays.
- **The cache hour.** `pilot wait`'s 50 min sits "inside the one-hour prompt cache" (`agents/pilot.md:63`, ADR
  0205). Past an idle hour the context would be read uncached anyway, so letting go at 60 min costs no warm cache.
- `deck/idle.mjs` already exists and is the deck's own idle exit (ADR 0136). The new module is `deck/listen-idle.mjs`.
- `deck/items.mjs` and `deck/server-wait.mjs` sit at the 800-line facade bar. The idle mark is a claims stamp,
  not an item field (L4).

### Seams

Deletion test: `wait.mjs`, the Stop gate, `handoff.mjs` and the look would each recompute "idle" and the let-go
time. That is the same duplication `lanes.mjs` removed for the lane refusal, so the rule lives once behind
`listenIdleOf`. Every other module touched passes the test as it stands. No fold slice: nothing shallow is folded.

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| `deck/listen-idle.mjs` (new) | `listenIdleOf(items, repo, now, { limitMs, live, wakes }) -> ListenIdle` | idle test, since, let-go time, waking replies | in-process |
| `/api/record` `idle` | `GET /api/record?repo=` → `{ …, idle: ListenIdle }` | the one spelling every client reads | local-substitutable (stub deck) |
| `deck/run-look.mjs` | `look(op, args)`: ops `turn`, `cleared` (adds `letgo`), `wake` (new) | claims, cooldown, idle stamp, trace rows | local-substitutable (fs + stub deck) |
| `hooks/handoff-mod.mjs` | `register(on)` | busy/idle, let-go state, the 30 s wake poll | true external (fake `on` and `$`) |
| `scripts/handoff.mjs` | `main(['--idle'])` | idle refusals, idle stamp | local-substitutable |
| `hooks/stop-gate.js` | Stop hook stdin → `{decision, reason}` | the idle-no-wait hold | local-substitutable |

## 4. Ubiquitous language

- **Idle**: no live ticket on the main lane and no live co-pilot in the repository (`lanesOf`, `isLiveCoPilot`).
- **Idle limit**: 60 min, or `PILOT_IDLE_MINUTES` in the daemon's environment.
- **Let-go time**: the idle clock's start (the latest `postedAt`, `repliedAt` or `resolvedAt` on the repository's items) plus the idle limit.
- **Idle hand-off**: a `handoff` item posted by `pilot handoff --idle`, marked by `claims/idle-<id>.stamp`.
- **Let go**: cleared with no submit, waiting on a wake.
- **Wake**: the let-go session's hand-off run because of a reply that would have woken the pilot's wait.

## 5. Locked decisions

The run's ADR is `docs/adr/NNNN-idle-listen.md` (S1).

- **L1 Let go is a clear with no submit.** Rejected: exit, which the host refuses (ADR 0183 A8).
- **L2 One idle rule, served by the daemon.** `listenIdleOf` sits behind `/api/record` `idle`, and the wait, the
  Stop gate, `pilot handoff` and the look all read it (the idle-main-lane L2 pattern). Rejected: each client
  computing it, since CommonJS hooks cannot import ESM.
- **L3 The idle clock is repository activity, not turns.** A wait's exit ends a turn every 50 min, so a turn-based
  clock would never reach the hour. The limit is 60 min, the cache hour (§3), shortened by `PILOT_IDLE_MINUTES` for QA.
- **L4 The idle mark is a stamp** (`claims/idle-<id>.stamp`, `deck/run-claim.mjs`), beside `posted-<pid>`.
  Rejected: an item field, because `items.mjs` sits at its facade bar.
- **L5 A wake is the existing hand-off.** The look's `wake` claims `wake-<id>` (`wx`) once and deletes the idle
  stamp. Then the mod runs `handOff`: clear, the lane's pickup and marker, `cleared`, and the fixed `PROMPT`. The
  reply is left untaken, and the fresh context's wait takes it. Rejected: submitting the reply text, which would
  put deck text in a prompt (ADR 0183 A4).
- **L6 The mod polls only while let go and not busy**, every 30 s through `$.clock.every`, which is proven while
  idle. It stops on a wake, a typed turn, or a closed hand-off. Rejected: a long-poll look through `$.process.run`,
  whose host timeout is unproven.
- **L7 A typed prompt ends the let-go** (spec 7). The look resolves the idle hand-off, and the pilot starts plain.
- **L8 The Stop gate's idle hold re-reads once after 3 s** before it blocks, so that a background wait started in
  the same turn has parked. *red team: without it, every correct idle turn end blocks.*
- **L9 `pilot handoff --idle` refuses before the let-go time.** *red team: an early idle hand-off would leave the
  Stop gate holding a session that has let go.* It needs no run record. With no record it lands nothing.

## 6. Assumed decisions

- **A1 What starts the new context: the let-go session's own mod** (spec 5). The deck starts no process.
  Tradeoff: a terminal closed by hand stays down until Start is pressed. Rejected: on a wake, the deck opens a
  visible window through `/start-session`. That works with the terminal closed, but it is a process start on a deck
  event rather than a press, which ADR 0050 rules out, and it opens a second window if the first still lives.
  *assumed*, posted as `itm_4e14911edbc7`. Answer: "Same terminal's mod (default)", the default as written.
  Verdict: stands — user chose Same terminal's mod
- **A2 Open pilot-posted items do not extend listening past the hour.** Their threads ride in the idle hand-off,
  and a reply on one wakes a fresh context. Tradeoff: a reply after the hour costs a fresh context of about 90 s.
  Rejected: listening while any item awaits, which never lets go overnight. *assumed*, not posted (main).
  Verdict: stands — a reply after the hour still wakes the let-go session, so no open item goes unheard

## 7. Out of scope

Restarting a closed terminal (A1). Keep-awake while a session has let go (ADR 0215 unchanged). A deck UI badge for
"let go". Crew waits (`--as qa|architect|…`), which keep their own deadlines (ADR 0205).

## 8. Slices

Width 2; longest stem 4

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | An idle wait knows its let-go time (walking skeleton) | 1, 3 | `deck/listen-idle.mjs` (new), `deck/server-routes.mjs` (`/api/record` `idle`), `deck/wait.mjs`, `deck/test/listen-idle.test.mjs` (new), `deck/test/wait-idle-listen.test.mjs` (new), `docs/adr/NNNN-idle-listen.md` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |
| S2 | The Stop gate holds an idle pilot with no wait | 2 | `hooks/stop-gate.js`, `hooks/test/stop-gate-idle-listen.test.js` (new) | S1 (`/api/record` `idle`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S2](slices/S2.md) |
| S3 | `pilot handoff --idle` posts the let-go record | 1, 3 | `scripts/handoff.mjs`, `deck/run-claim.mjs` (`idleFile`), `agents/pilot.md` (listening rule), `scripts/test/handoff-idle.test.mjs` (new), `scripts/test/pilot-rules.test.mjs` | S1 (`/api/record` `idle`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S3](slices/S3.md) |
| S4 | The session lets go | 4 | `deck/run-look.mjs` (`cleared` → `letgo`), `hooks/session-handoff.js` (idle skip), `hooks/handoff-mod.mjs` (let-go state), `deck/test/run-look.test.mjs`, `hooks/test/handoff-mod.test.mjs`, `hooks/test/session-handoff-idle.test.js` (new) | S3 (`idleFile` stamp) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S4](slices/S4.md) |
| S5 | A deck reply wakes a fresh context | 5, 6, 7 | `deck/listen-idle.mjs` (`wakes`), `deck/server-routes.mjs` (`wakes` input), `deck/run-look.mjs` (`wake`), `hooks/handoff-mod.mjs` (poll), `deck/test/run-look-wake.test.mjs` (new), `hooks/test/handoff-mod-wake.test.mjs` (new) | S1 (`deck/listen-idle.mjs`), S4 (`deck/run-look.mjs`, `hooks/handoff-mod.mjs`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S5](slices/S5.md) |

The ticket estimated 4 slices. It is 5 because the let-go is cut from its record (S3/S4) to keep each diff under 400
lines and one risk per slice. *red team:* S2 and S3 first shared `agents/pilot.md`. S2 gave its rule up so that the
two run side by side. S4's `cleared` first deleted the posted stamp on a let-go, which left S5 with no owner to wake,
so S4 keeps it. Every clear and submit proven so far ran inside `turn.complete`, never from an idle timer, and S5
rests on one. So S4, the earlier slice, carries a live probe of it (S4 behaviour 5).

## 9. Acceptance evidence

QA environment (`itm_7d1b504d03df`, "Scratch repo + one real session"): a scratch repository, the deck on a spare port, `PILOT_IDLE_MINUTES=3`, one real pilot session:

1. After a landing, the pilot's wait is up and the tab reads `listening`. A chat message is answered within 2 min (spec 1).
2. Kill the wait by its task id: the next turn end is held with "start one background `pilot wait`" (spec 2).
3. At minute 3 the wait prints `LET GO`, the idle hand-off appears listing the open threads, and the status line's ctx drops under 5% with no new prompt (spec 3, 4).
4. A chat message is answered by a fresh context within 90 s with no terminal input. `pilot trace <id>` shows `letgo`, `woken` and `submitted` (spec 5).
5. Inside the limit, a chat message reaches the live wait and the trace shows no `woken` (spec 6).
6. After a second let-go, type `hi` in the terminal: no wake follows, and the idle hand-off reads resolved (spec 7).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | | | | – | 1, 3 |
| S2 | planned | | | | S1 | 2 |
| S3 | planned | | | | S1 | 1, 3 |
| S4 | planned | | | | S3 | 4 |
| S5 | planned | | | | S1, S4 | 5, 6, 7 |
| idle-listen | planned | feat/idle-listen | | | S1-S5 | 1-7 |
