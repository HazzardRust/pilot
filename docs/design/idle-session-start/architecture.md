# idle-session-start: idle let-go counts the session's start

Feature `idle-session-start` · ticket `itm_b259326a02fb` · branch `design/idle-session-start` from `origin/hazzardrust-pilot` 04f73893 ·
merge: none (no other red ticket) · grilling depth: forks (`itm_43a291eba2a6`) · QA environment: seeded scratch deck (`itm_3527ccf1d29b`) ·
amends ADR 0234 L3 · cause confirmed by the analyst (`itm_41aaa62cd7bd`, proposal `itm_fe088938ed0e`)

## Overview

- **What changes**: The idle clock that decides when an idle pilot lets go now also counts when a session joined the deck. Until now it counted only the repository's deck items.
- **Why**: "why did the session just /clear? additionally it didnt continue with any work". A session opened in a repository quiet for over an hour let go on its first `pilot wait`, and its terminal was cleared about a minute after the user opened it.
- **What you'll notice**: A fresh pilot session listens a full idle hour (60 min) before it lets go, however long the repository was quiet before it started. After a real idle hour it lets go exactly as before.
- **Can it be undone**: Yes, by reverting the feature PR. No stored data is written or rewritten. The clock reads the run registrations the deck already keeps.

## 1. Problem

On 2026-12-02 two pilot sessions started at 04:21. Their repositories' newest deck items were 66 and 81 minutes old. Each session's
first `pilot wait` printed `LET GO after 60 idle minutes` at once. The session then ran `pilot handoff --idle`, and the hand-off mod
cleared the terminal 46 s and 2.7 min after the user opened it. No work continued, because a let-go submits nothing by design
(ADR 0234 L1). The idle clock is newest item activity + 60 min, and it has no term for a session that has just started.

## 2. Spec

Spec 1-5 confirmed by the pilot (2026-12-02). Line 6 is the red team's implied line, *assumed*.

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | A session that starts in a repository idle past the limit does not let go on its first wait: `letGoAt` ≥ its run's `startedAt` + limit. | Scratch deck seeded with old items, `PILOT_IDLE_MINUTES=5`, a run registered (`POST /api/runs`, as the session's client does). `pilot wait --as pilot --timeout 1` prints `NO REPLY after 1 minutes`, where 0.9.13 prints `LET GO` within 2 s. A `listenIdleOf` test fails before the change. | NO REPLY, 1 of 1 runs |
| 2 | A start the deck missed (`/api/started` ECONNREFUSED, as at 04:21:21) still counts: the clock reads the run registration, which the session's client retries and which starts the deck if none answers. *practitioner: an incident reviewer replays the real stamps* | The same scratch run with no `/api/started` call prints NO REPLY. A replay test on the 2026-12-02 stamps (electrical-sales run 04:21:26, newest item 03:00:00; pilot run 04:23:26, newest item 03:15:36) gives `letGoAt` 05:21:26 and 05:23:26, not 04:00 and 04:15. | 2 of 2 incidents held |
| 3 | The let-go after a real idle hour is unchanged (ADR 0234 L2, L9): one rule served by the daemon, no client computing its own. `pilot handoff --idle` still refuses before the let-go time. | With the run start and the newest item both older than the limit, the same wait prints `LET GO after 5 idle minutes` at once. `pilot handoff --idle` before `letGoAt` refuses `idle until <time>`. The existing idle-listen tests pass. | LET GO within 5 s; 0 failures |
| 4 | The start record survives a deck restart. | Restart the scratch deck within the limit after the run registered: the next wait still prints NO REPLY. | NO REPLY after restart |
| 5 | A run on another repository, or a run whose `startedAt` is unreadable, does not move this repository's clock. *(implied)* | `listenIdleOf` test. | 2 cases |
| 6 | A fresh pilot session in a long-idle repository is held by the Stop gate until it parks a wait, as any idle pilot under the limit is (idle-listen spec 2). *(implied; red team)* | `idleRecordOf` on a temp store with a fresh run serves a `letGoAt` an hour ahead. The Stop gate's existing pin (`hooks/test/stop-gate-idle-listen.test.js`: blocks before `letGoAt` with no parked wait) then holds unchanged. | `letGoAt` > now; existing pin green |

Cannot mean here: a floor computed by the wait or any other client (a second idle rule, breaking L2), or a clock that turns
reset (L3).

*practitioner: an SRE designing idle timeouts*: session establishment resets an idle timer, as SSH's `ClientAliveInterval` counts from login. That is spec 1 itself.
The raw material is the live store's runs and `handoff-trace.jsonl` (spec 2's replay). What confirms it outside the code is the scratch-deck wait (spec 1, 4).

## 3. Findings

- **The rule.** `deck/listen-idle.mjs:44-51` `listenIdleOf(items, repo, { limitMs, live, wakes })`: `since` = newest `postedAt`/`repliedAt`/`resolvedAt` over the repository's items; `letGoAt = since + limitMs` while idle. `idleRecordOf` (:68-75) feeds it from the store and is called once, `deck/server-routes.mjs:613`, inside `GET /api/record`.
- **The readers.** `deck/wait.mjs:211-218, 300-305` (LET GO on the first pass), `hooks/stop-gate.js:267-268`, `scripts/handoff.mjs:159-165` (`--idle` refusal). Each reads only `idle.letGoAt`, so all of them follow the rule with no edit.
- **The start already on the deck.** Each session's MCP client (`deck/client.mjs:292 registerSession`) POSTs `/api/runs { repo, pid, session }` on joining. `newRun` stamps `startedAt` from the daemon's clock (`deck/runs.mjs:139-148`). `ensureOnTheDeck` (`client.mjs:448-464`) starts the deck if none answers, tries 3 times at startup (`:585`) and rejoins on any refused tool call (`:486-495`). A rejoin with the same session key keeps the row and its `startedAt` (`store-runs.mjs:457-469`).
- **Persistence.** `startedAt` is portable run state in `deck.json`. Only `pid`, `session` and `lastSeenAt` go to `machine.json` (`store-codec.mjs:190`). So a deck restart keeps it (spec 4) with no new field.
- **The incident, measured** in the live store (`~/.claude/pilot/deck.json`): run `run_ba9d110409e2` electrical-sales `startedAt` 04:21:26.190Z, idle hand-off posted 04:22:03. Run `run_55bc69255cd8` pilot `startedAt` 04:23:26.365Z, idle hand-off posted 04:24:01. Both runs registered before their let-go, so the run rule would have held both sessions.
- **`/api/started`** (`deck/run-look.mjs:379-403`, `server-routes.mjs:717-723`) only releases the co-pilot. It writes nothing durable, and it failed on 2026-12-02. The design does not lean on it.

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| `listenIdleOf` (`deck/listen-idle.mjs`) | `listenIdleOf(items, repo, { limitMs, live, wakes, runs }) -> { idle, since, letGoAt, limitMinutes, wakes }` | the session-start term: the newest `startedAt` of `repo`'s runs joins the item stamps | in-process |
| `idleRecordOf` (`deck/listen-idle.mjs`) | `idleRecordOf(items, repo, coPilot) -> { idle, listening }` | reading the stored runs (`listStoredRuns`) beside the replies it already reads | local-substitutable (a temp store dir) |

Deepening pass. Deletion test on `listenIdleOf`: its 4 readers would each recompute the clock, so it stays. `idleRecordOf` is shallow but already the one adapter between the store and the rule, so the run read goes there rather than into the route. No fold changes code beyond these two.

## 4. Ubiquitous language

- **Session start**: a run's `startedAt`, the moment a session's client registered on the deck. It is not `/api/started` and not the reported-in stamp.
- **Idle clock**: the newest repository activity, item stamps and session starts alike. `since` serves it.
- **Let-go time**: the idle clock plus the idle limit (GLOSSARY, amended to name session starts).

## 5. Locked decisions

- **L1** Session start counts as repository activity in the one rule: `since` = max(newest item stamp, newest `startedAt` of the repository's runs). Amends ADR 0234 L3, keeps L2. Cited ADR NNNN. *Rejected*: a wait-side floor from the reported-in stamp, which is a second idle rule (L2); a turn or wait clock, under which a wait exits every 50 min and never lets go; prose in `agents/pilot.md`, which nothing enforces.
- **L2** All stored runs of the repository are read, not only live ones: the rule stays pure, with no pid probe on each `/api/record`. A dead session's start is old, so it moves nothing once its hour has passed.
- **L3** Grilling depth: forks (`itm_43a291eba2a6`).
- **L4** QA runs on a seeded scratch deck on this machine (`pilot deck --scratch --seed-store`, short `PILOT_IDLE_MINUTES`), never the live deck at 127.0.0.1:4321. No migrations, no database (`itm_3527ccf1d29b`).

## 6. Assumed decisions

- **A1** Start source. This departs from the mechanism on the ticket the user said Yes to (`itm_fe088938ed0e`).
  | Path | Files | Est. diff | Covers |
  | --- | --- | --- | --- |
  | **Run registration (default)**: `since` takes the repo's newest run `startedAt` | `deck/listen-idle.mjs` + tests, ADR, glossary | about 120 lines, about 25 of them source | spec 1-6. A missed `/api/started` is irrelevant, because the client's join retries and starts the deck. Restart-safe through `deck.json`. |
  | Ticket's path: `/api/started` writes a start stamp (`claims/start-<repo>.stamp`); the first `pilot wait` re-reports the session's reported-in stamp (`mod-<pid>.stamp`) when `idle.since` is older | `deck/listen-idle.mjs`, `deck/server-routes.mjs`, `deck/run-claim.mjs`, `deck/wait.mjs`, `deck/store-runs.mjs` + tests | about 350 lines, about 110 of them source | spec 1-4. A second write path. A late re-report re-runs the co-pilot release on a lane the new session may already hold, unless it is guarded by grant time. It depends on `CLAUDE_PID` in the wait's environment. |
  *Default*: run registration. *Trades away*: a session whose deck client never joined has no start. Such a session cannot use deck tools at all, so it cannot run a pilot. Posted for its verdict.
  User's answer (`itm_ae2a0ba8dba9`): "Run registration (default)".
  Verdict: stands — the user chose run registration on itm_ae2a0ba8dba9
- **A2** Which registrations count: every run row of the repository. Registrars, from a grep of `/api/runs` POSTs: only `deck/client.mjs:294`, one per Claude Code process with the plugin, whose subagents share its MCP client. The other is `deck/scratch.mjs:250` on a scratch deck only. The hand-off mod, hooks, crew agents and `pilot wait` register nothing. A session opened in a worktree registers the worktree path, which `sameRepo` does not fold into the repository, so it does not count. *Default*: every row, since the clock is repository activity (ADR 0234 L3) and the daemon cannot tell a pilot session from a plain `claude` in the same directory. *Worst case*: each new Claude Code process opened in the repository root defers an idle pilot's let-go to that start + limit, at most 60 min per start. Processes restarted there more often than every 60 min defer it indefinitely, which is the same as items being posted that often today. *Rejected*: pilot sessions only, which needs a session kind on the run row, a client change. Stands assumed (forks depth): both paths deliver spec 1-6.
  Verdict: stands — no queued ticket or other run touches listen-idle; the worst case only defers a let-go, as posting items does
- **Rejoin and /clear** (evidence, not prose). A rejoin with the same session key keeps `startedAt`: pinned today at `deck/test/register-again.test.mjs:36`, and S1 behaviour 4 pins it at the rule. A `/clear` (a hand-off or idle let-go clear) keeps the same run row, because Claude Code does not restart MCP servers on `/clear`. Live store: `run_55bc69255cd8` (pilot) has `startedAt` 04:23:26 from before the 04:24:07 let-go clear, and `lastSeenAt` 05:03:29 after it, on the same row. Either outcome is harmless to spec 3: the let-go happens before its clear, so the clear cannot postpone it. A new `startedAt` after a clear would only make the woken context listen its own full hour.
- red team: the Stop gate (`hooks/stop-gate.js:267`) now holds a fresh session in a long-idle repository until it parks a wait. That is idle-listen's intent, so it was added as spec 6, not a change.
- red team: a run registered after the session's first wait would not hold it. Attacked with the incident data, where registration came 37 s and 35 s before each let-go. `ensureOnTheDeck` joins at client startup, before any turn, so it stands.
- red team: losing `machine.json` drops the session key, so a rejoin registers a new run with a later `startedAt`. That moves the let-go later, the safe direction.

## 7. Out of scope

- The co-pilot release that `/api/started` missed on 2026-12-02 (a separate path; no evidence it mattered here).
- Sessions with no deck client (no plugin MCP server), which cannot run a pilot.
- Any change to the idle limit, the let-go itself, the wake, or `agents/pilot.md`.

## 8. Slices

Width 1; longest stem 1

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | a fresh session listens a full idle hour (walking skeleton) | 1, 2, 3, 4, 5, 6 | `deck/listen-idle.mjs`, `deck/test/listen-idle.test.mjs`, `deck/test/idle-session-start.test.mjs` (new), `docs/adr/NNNN-idle-session-start.md` (new), `GLOSSARY.md` | – | `pilot:typescript-reviewer` | [S1](slices/S1.md) |

One slice: every spec line follows from one term in one rule, about 120 changed lines with tests.

## 9. Acceptance evidence

On the seeded scratch deck (L4), with `PILOT_IDLE_MINUTES=5`:
1. A run registered in a repository whose newest item is older than 5 min: `pilot wait --as pilot --timeout 1` prints `NO REPLY after 1 minutes` (spec 1, 2).
2. The scratch deck restarted: the same wait still prints NO REPLY (spec 4).
3. 5 min later, with no activity: the wait prints `LET GO after 5 idle minutes` within 5 s, and `pilot handoff --idle` before that refuses `idle until <time>` (spec 3).
4. `node --test deck/test/listen-idle.test.mjs deck/test/idle-session-start.test.mjs`: the replay of 2026-12-02 and the other-repo and unreadable cases pass (spec 2, 5). A fresh run's record serves a future `letGoAt`, and the Stop gate's existing pin holds (spec 6).

## 10. Status table

| Slice | State | Branch | PR | Worktree | Blockers | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | `feat/idle-session-start-s1` | – | – | – | 1, 2, 3, 4, 5, 6 |
| idle-session-start | planned | `feat/idle-session-start` | – | `pilot-feat-idle-session-start` | S1 | 1-6 |
