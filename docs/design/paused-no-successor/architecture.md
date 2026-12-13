# paused-no-successor: no successor ask for a ticket a blocking question holds

Ticket `itm_70fd1fc9d460` · base `hazzardrust-pilot` (e43b9d72) · GitHub #244, third smaller find · ADR NNNN (`docs/adr/NNNN-paused-no-successor.md`)

## Overview

- **What changes**: Some tickets wait on a question only you can answer. The deck no longer asks for a fresh builder on such a ticket. The lane names the ticket and the question it waits on. Once you answer, the ask comes back as today.
- **Why**: Today the deck asks anyway. The pilot starts a builder, stops it, and is asked again. That loops for up to 20 minutes, until the deck pauses the ticket.
- **What you'll notice**: The pilot moves on to the next ticket it can build, or stops. The lane line reads `none runnable: <ticket> blocked on <question>`.
- **Can it be undone**: Two-way door. Only a read rule changes; nothing stored changes shape.

## 1. Problem

When a co-pilot pauses itself (context advisory, `hooks/lib/guard-advice.js:55`) on a ticket that an open blocking
question holds, the pilot's Stop hook keeps asking for a successor co-pilot on that ticket. The pilot follows
`agents/pilot.md:135` (release, co-pilot, spawn), the successor has nothing it may do, it is released, and the hook
asks again, until the deck's yield (`deck/lanes.mjs:25`, 20 min, live holder only) turns the ticket green and paused.

## 2. Spec

Lines 1-6 proposed by the architect and accepted by the pilot (2026-12-13); line 2 departs from the ticket's draft wording by A1.

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | A released yellow ticket with an unanswered blocking item gets no `is released — deck_ticket co-pilot it` refusal from the Stop hook; another runnable ticket's refusal, else none. | Real-deck `stopGate.run` test: 0 successor refusals; red on the base, green after. practitioner: scheduler designer — one runnable rule: the successor and the `next` pick both pass the same blocker check. |
| 2 | `deck_ticket release` on it answers in one line naming the next runnable ticket, or `Yellow: empty, blocked: <T> on <Q>`; never `successor <T>`. | Deck tool test on the answer string; 0 occurrences of `successor`. practitioner: deck trace reader — the observed loop was a `released`/`granted` pair per stop; the test replays release → stop → stop and finds 0 asks for T. |
| 3 | The co-pilot lane reads `co-pilot: none runnable: <T> blocked on <Q>` (not `orphaned`), and `pilot wait`'s blocked list carries `<T> on <Q>`. | `lanes-why` test: 2 exact strings, 0 `orphaned` for T. |
| 4 | Its open crew-handoff yields no `successor owed` row and no crew-wait nag while blocked. | `successor-owed` test: 0 rows; `crewWaitOf` → []. |
| 5 | Once the question has a user message or closes, the next stop asks for its successor as today, and the crew wait fires once. | Same tests, question answered: 1 successor refusal, 1 owed row, 1 due crew wait. |
| 6 | The pilot's paused rule releases, then grants only if the release answer names no blocker. | Read of `agents/pilot.md:135`: 1 line changed, 1 branch on `blocked:`; security reviewer (agent configuration). |

## 3. Findings

| Where | What |
| --- | --- |
| `deck/lanes.mjs:137-139` | `successor` = the stored co-pilot's released ticket if open and yellow; no blocker check, so it bypasses `runnableYellowOf`. Cause. |
| `deck/lanes.mjs:158` | Its refusal, echoed by `hooks/stop-gate.js:381-383` via `GET /api/record` `lanes.refusal`. |
| `deck/lanes.mjs:170`, `deck/server-tools.mjs:556-590` | `yellowClause` ends the `release`/`co-pilot`/`need` answers: today `Yellow: empty, successor T`. |
| `deck/lanes.mjs:83-89` | `skipReasonOf`: `draining`, then `orphaned` (any non-legacy `grantedAt`), then `blocked on`. A released blocked ticket reads `orphaned`. |
| `deck/crew-handoff.mjs:46-51` | `successorOwedOf`: open crew-handoff on an open yellow ticket not held live; no blocker check. Feeds `owedThreadsOf` (`deck/owed.mjs:53`) and `crewWaitOf`/`noteCrewWait` (`deck/store-tickets.mjs:420-443`). Cause. |
| `deck/items.mjs:749` | `unansweredBlockers(items, ticketId)`: open blocking question/walkthrough with no user message. File is at 799 lines (800 cap, `facades.test.mjs`): add nothing there. |
| `deck/store-runs.mjs:363-386` | `setCoPilot` grants any open yellow ticket; the grant closes its crew-handoffs (`server-tools.mjs:584`). Unchanged (A1). |
| `deck/store-tickets.mjs:450-455` | `finishYieldIn`: release of a yielding ticket turns it green+paused, which is what ends today's loop. |
| `agents/pilot.md:135` | Unconditional "paused ticket with an open crew-handoff: release, co-pilot, spawn its successor". |
| `hooks/test/stop-gate-idle-lane.test.js` | Real-deck harness `onADeck` for the Stop hook; the pattern spec 1's test follows. |
| `hooks/session-handoff.js:422-427` | `CO_PILOT_LINE` already accepts `none runnable: T blocked on Q`; no hook change. |

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Successor rule (`deck/crew-handoff.mjs`) | `successorDue(items, ticketId, repo): boolean` | The open/yellow/same-repo check duplicated at `lanes.mjs:138` and `crew-handoff.mjs:50`, plus the new blocker check | In-process |
| Lanes (`deck/lanes.mjs`) | `lanesFrom(items, repo, opts)` → `{ coPilot, yellowClause, refusal, blocked, … }` | `skipReasonOf` order; the blocked `yellowClause` | In-process |
| Stop hook (`hooks/stop-gate.js`) | `run(input)` → `{ decision, reason }` or null | nothing new: echoes `lanes.refusal` | Local-substitutable (real deck on a port) |

Deletion test: `successorDue` earns its keep (two callers, one rule); a separate predicate in `items.mjs` was rejected for the line cap.

## 4. Ubiquitous language

| Term | Means |
| --- | --- |
| Released ticket | Open yellow ticket the stored co-pilot entry names with `live: false`. |
| Blocked | Has an `unansweredBlockers` entry: an open blocking question or walkthrough with no user message. |
| Successor ask | Any of: the `is released` refusal, `successor T` in a lane line or clause, a `successor owed` row, the crew-wait nag. |
| Self-pause | A co-pilot's context-advisory pause, posted as a crew-handoff; distinct from the deck's yield. |

## 5. Locked decisions

- **L1** One predicate `successorDue` in `deck/crew-handoff.mjs`, read by `lanesFrom` and `successorOwedOf`. Rejected: a blocker check at each site (two rules drift); a predicate in `items.mjs` (799/800 lines).
- **L2** Blocked is `unansweredBlockers` non-empty: a user message on the question counts as answered, matching `runnableYellowOf` and `yieldsDue`. Rejected: open-only, which would keep the ticket waiting on a pilot that has not closed an answered question.
- **L3** `skipReasonOf` checks `blocked on` before `orphaned`, so the lane names the question. Rejected: a successor-only branch, which would leave `orphaned` on the line and the question unnamed.
- **L4** With nothing held, no successor and nothing runnable, `yellowClause` reads `Yellow: empty, blocked: <blocked list>` when the list is non-empty. Rejected: `Yellow: empty`, which leaves the release answer silent on why.
- **L5** No hook code changes: the hooks echo deck strings already in their accepted shapes.
- **L6** Grilling depth `forks` — the user pressed Forks on itm_43b6270fb211 (2026-12-13T10:12Z). QA environment: this machine, assumed.
- **L7** The ADR is `docs/adr/NNNN-paused-no-successor.md`, numbered at landing.

## 6. Assumed decisions

- **A1** `deck_ticket co-pilot` on a blocked ticket stays unrefused. Default taken: no refusal. Trade: a pilot granting by hand spends one spawn before the 20-min yield. Rejected: a refusal in `setCoPilot` with a Continue-switch exemption (~20 lines, a new refusal path). Posted itm_c1c9ca869ec9 (plain).
  Verdict: stands — assumed: grant on a blocked ticket left unrefused, itm_c1c9ca869ec9 open
  Answer (user, 2026-12-13T10:12Z, itm_c1c9ca869ec9): "No refusal (default)": the default as written.

## 7. Out of scope

- The other #244 finds (fix proof, integrate's conflict file, `pilot checks --leg`): gate-tooling and other tickets.
- The deck's yield timing (`YIELD_MS`) and `finishYieldIn`.
- Any change to `hooks/stop-gate.js`, `hooks/session-handoff.js`, or the crew-handoff item's shape.

## 8. Slices

Width 1; longest stem 2.

| Slice | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- |
| S1 A blocked released ticket gets no successor ask | 1, 2, 3, 4, 5 | `deck/crew-handoff.mjs`, `deck/lanes.mjs`, `deck/test/lanes-why.test.mjs`, `deck/test/ticket-tool-lanes.test.mjs`, `hooks/test/successor-owed.test.js`, `hooks/test/stop-gate-idle-lane.test.js`, `docs/adr/NNNN-paused-no-successor.md` (new) | – | `pilot:typescript-reviewer` | [S1](slices/S1.md) |
| S2 The pilot's paused rule stops at a blocked release | 6 | `agents/pilot.md` | S1 (the `Yellow: empty, blocked:` clause) | `pilot:security-reviewer` | [S2](slices/S2.md) |

red team: walked S1's first behaviour against `lanesFrom`: with `successor` now undefined for a blocked ticket, `skipped` (lanes.mjs:142) includes it, and without L3 it would read `orphaned` — L3 moved into S1. Attacked `crewWaitsDue` (store-tickets.mjs:436): it re-reads `crewWaitOf`, so an armed timer for a now-blocked handoff is refused by `noteCrewWait`'s re-check, not fired; covered by spec 4. Attacked the 800-line cap: `items.mjs` 799 → predicate moved to `crew-handoff.mjs` (63 lines). S2 cannot half-build S1's seam: it cites the clause by text only.

## 9. Acceptance evidence

1. `pilot test` green; spec 1's Stop hook test red on the base, green on the feature tip.
2. The `release` answer string for a blocked ticket in the deck tool test (spec 2).
3. The lane line and blocked list strings (spec 3); owed and crew-wait empties (spec 4); and their return once answered (spec 5).
4. `agents/pilot.md:135` read beside the clause (spec 6).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1, 2, 3, 4, 5 |
| S2 | planned | – | – | – | S1 | 6 |
| paused-no-successor | planned | feat/paused-no-successor | – | – | S1, S2 | 1-6 |
