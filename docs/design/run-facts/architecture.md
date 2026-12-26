# run-facts: a job's progress is recorded by the tools

Ticket `itm_8c929098dec5`, lines 5, 7, 8 and 10 · base `hazzardrust-pilot` (2517f2af) · read from `origin/feat/build-in-layers` (79980647) · ADR NNNN (`docs/adr/NNNN-run-facts.md`)

## Overview

- **What changes**: Pilot's own tools write down a job's progress as it happens. The deck shows each fact with its age, and one command prints the same state.
- **Why**: "we just need to give it a good way to store its state so we can observe it from the deck and from other agents." Until now an agent typed the progress by hand, and often did not.
- **What you'll notice**: The Status page says how long ago each part changed and what a waiting part waits for. It names agents that went quiet, the last failed check, and a short note.
- **Can it be undone**: Two-way door; a revert undoes it, and older jobs load as before. It affects everyone who watches a running job.

## 1. Problem

The co-pilot types its progress into the run record. 28 of the 43 runs updated since 15 December hold any agent row (ticket logbook), and typed
times can be wrong: the last three rows of `landing-fixes` all end in the same second, 7 to 19 seconds after they start. Nothing shows how old a fact is.

## 2. Spec

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | (ticket 5) A crew agent's start and stop are on the run record with no `deck_status` call. | Test: 1 spawn and 1 stop give 1 row with both times. Run: a session that spawns 2 crew agents shows 2 rows, 0 typed by hand. |
| 2 | (ticket 5) A pushed part, a merged part and a red check are recorded the same way, each with its time. A part moves to `pushed <sha7>`, then `integrated <sha7>`. | Test against a real temporary repository: 1 quiet push, 1 merge, 1 refused merge and 1 red run each change the record once (practitioner: a build-system engineer, who trusts git and the test log over a report). |
| 3 | (ticket 7) The Status page shows each part's age, what a waiting part waits for, crew agents with no recorded stop and when each was last heard, the last red check, and the co-pilot's note with its age. | Look: 1 scratch run in the web deck and in Rune, side by side; all 5 kinds of fact in both. |
| 4 | (ticket 8) `pilot state --ticket <id>` prints all of line 3, plus every stop, branch and worktree. | Run: from a worktree, exit 0. Read: a fresh agent given only the output names the parts already built and the next to start, 0 wrong. |
| 5 | An agent that dies keeps its row with no stop, and its last-heard age grows. Two writers at once both land. | Test: a silent agent has 0 recorded stops; 2 concurrent writes leave 2 facts. |
| 6 | (ticket 10) Old records and plans load as before, and typed `deck_status` calls still work beside the tools. | Test: a record without the new fields gives 0 errors and no ages; 1 agent recorded by both the tool and by hand is 1 row. |

### 2.1 Edge cases

| # | Spec | Case | What it shows | What to do next | Slice | Evidence |
| --- | --- | --- | --- | --- | --- | --- |
| E1 | 5 | An agent is killed | "last heard 14 mins ago, no stop recorded" | the co-pilot decides | S1 | test |
| E2 | 1 | A stopped agent is messaged and works again | running again, while last heard is later than its stop | nothing | S1 | test |
| E3 | 2 | The deck is down when a fact happens | the tool succeeds; that fact is missing | the next push or stop looks at git again; a missed merge is typed | S1, S3 | test |
| E4 | 1 | A planning agent, or one of another repository, stops | nothing is recorded | nothing | S1 | test |
| E5 | 2 | The co-pilot types a state after a tool did | the typed one, until git holds a newer commit | nothing | S1 | test |
| E6 | 4 | The ticket has no record, or the deck is down | one line saying which, exit 1 | start the deck | S1 | test |

## 3. Findings

Paths are at 79980647.

- **The record already has the places.** `agents` rows with `start` and `end` (`deck/run-times.mjs`), `slices` rows with `state`, `after`, `branch`, `worktree` (`deck/status.mjs`), `tests` copied from the test ledger (`deck/runs.mjs` `withTestRuns`). Only the writer and the times are missing.
- **Spawns.** 426 of 426 crew spawns in this repository's transcripts came back `async_launched` with `agentId`; 457 of 595 implementer and reviewer descriptions name `S<n>`. Probe: a read-only node script over `~/.claude/projects/<this repository>/**/*.jsonl`, newest 500 files, `Agent` calls.
- **Pushes.** 431 of 609 push commands were quiet (same probe, commands matching `git … push`), so the output cannot be read. Git's `refs/remotes/*/<branch>` moves on every push and all worktrees share it.
- **Last heard.** `hooks/agent-roster.js` stamps `agentStampPath(id)` at most every 30 s. The file's time outlives a deck restart and costs no store write.
- **Whose job.** `laneTicketOf` (`deck/lane-ticket.mjs`) maps a crew type to its ticket; `isYellowCrew` names the crew.
- **Two writers.** Only the deck process writes the store, and its read, change and write run without a pause.
- **What can start.** `startable` (`deck/schedule.mjs`) is the one rule, so the waiting reason uses it.
- **Row fields are closed.** `requireRow` refuses an unknown field and rebuilds each row, so a stored time must be carried across it.
- **Line bars (800).** `deck/server-routes.mjs` 798, `deck/store-runs.mjs` 797, `scripts/integrate.mjs` 780. New code goes in new files.
- **Unconfirmed**: that a hook payload's `tool_response` for `Agent` carries `agentId` as the transcript does (S1 behaviour 7). That no reader of the test ledger breaks on a `ci` row (S3 behaviour 3).

**Seams**

| Seam | Interface | Behind it | Category |
| --- | --- | --- | --- |
| `deck/facts.mjs` (new) | `noteFact(fact)` | whose record, which part, forward-only states, git look, one write | local-substitutable (temporary store and repository) |
| `deck/run-state.mjs` (new) | `runState(record, opts)` | ages, waiting reasons, quiet agents, last red check; read by the command and both decks | in-process |
| `deck/run-times.mjs` | `agentFact`, `agentTimes` | one row per agent, tool and typed rows joined | in-process |
| `deck/status.mjs` | `mergeSliceTable` | when each state last changed | in-process |
| `hooks/run-facts.js` (new) | `run(input)`, `stopped(input)` | which tool calls are facts | local-substitutable (stub deck) |
| `scripts/send-fact.mjs` (new) | `sendFact(fact)` | a short post that never fails its command | local-substitutable (stub deck) |

## 4. Ubiquitous language

- **Fact**: something a tool saw happen, with its time.
- **Last heard**: the time of an agent's latest tool call, to 30 seconds.
- **Stop**: an agent's recorded end. Never inferred.
- **Note**: the co-pilot's own line on what runs, what waits and why.
- **Part**: one row of a plan, `S<n>`.

## 5. Locked decisions

- **L1** Pilot's tools record progress; an agent's typing is a supplement. From the user's message on the ticket. Rejected: a stricter prompt, which is what gave 28 of 43.
- **L2** An end is never guessed; the deck shows the age. From the ticket's risk line.
- **L3** Old records and plans load unchanged, with no migration. From ticket line 10.

## 6. Assumed decisions

- **A1** The note is a field of its own, `note`, at most 400 characters. Tradeoff: one more field. Rejected: reusing `next`, which also reopens a finished run. Level: technical
  Verdict: stands
- **A2** With the deck down, a fact is lost and the tool still succeeds. Tradeoff: a gap until the next push or stop. Rejected: a queue on disk, a larger change. Level: functionality
  Verdict: stands
- **A3** A typed state stands until git holds a newer commit for that part. Tradeoff: a wrong typed state can stand. Rejected: the tool always wins, which would undo a deliberate correction. Level: functionality
  Verdict: stands
- **A4** Grilling level is No grilling, the user's answer on itm_d882b7e62c3b (2026-12-26). Tradeoff: these choices are seen first at Gate 1. Rejected: grilling each choice before the plan. Level: functionality
  Verdict: stands
- **A5** The Status page lists only agents with no recorded stop; the command lists all. Tradeoff: history is one command away. Rejected: up to 100 rows on the page. Level: functionality
  Verdict: stands
- **A6** A spawn that names no part takes its parent agent's part, else none. Tradeoff: some rows carry no part. Rejected: guessing from the prompt's text. Level: technical

red team: a quiet or background push is missed if the output is read, so S1 reads git's own refs, at each push and at each crew stop.
red team: `requireRow` would drop or refuse the stored times on the next typed call, so `mergeSliceTable` carries them (S1).
red team: writing `run.json` on every fact would leave the feature worktree dirty after the last merge, so it is written only when a push gives a part its branch (S1).
red team: a typed start arriving after a fast agent stopped would open a second row, so a start inside a recorded run joins it (S1).
  Verdict: stands

## 7. Out of scope

- Ticket lines 1 to 4, 6 and 9: the user's own session. `agents/pilot-co-pilot.md` and `agents/pilot-implementer.md` are not edited.
- Waking the co-pilot on a fact; a history of every state; a graph of ages.
- **After the user's prompt session merges**, these lines of `agents/pilot-co-pilot.md` (at 79980647) can go or change: 47 (move each row by hand), 63 (an `agents` row per spawn), 27-29 (a successor reads `pilot state` first), 44 (`pilot ready` after each step; ticket line 2). Kept: 39, 68, 84, 89 and 92, which carry things no tool sees. `agents/pilot-implementer.md` has none.

## 8. Slices

Width 2; longest stem 2. About 620 changed lines: S1 about 380, S2 about 130, S3 about 110.

| Slice | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- |
| S1 Agents and pushes record themselves, and one command prints the job | 1, 2, 4, 5, 6 | `deck/facts.mjs` (new), `deck/run-state.mjs` (new), `deck/run-times.mjs`, `deck/status.mjs`, `deck/runs.mjs`, `deck/tools.mjs`, `deck/server-tools.mjs`, `deck/server-routes.mjs`, `deck/record-answer.mjs`, `deck/schedule.mjs`, `deck/README.md`, `bin/pilot.mjs`, `docs/OPERATING.md`, `hooks/run-facts.js` (new), `hooks/post-tool.js`, `hooks/subagent-stop.js`, `hooks/lib/deck.js`, `deck/test/facts.test.mjs` (new), `hooks/test/run-facts.test.js` (new) | – | `pilot:typescript-reviewer` | [S1](slices/S1.md) |
| S2 The Status page shows the facts and their age in both decks | 3, 6 | `deck/view/status.mjs`, `deck/ui/render-rail.mjs`, `deck/ui/render-strip.mjs`, `deck/ui/deck.css`, `deck/rune/src/regions/status.rs`, `deck/rune/tests/deck/status.rs`, `deck/test/view-status.test.mjs` | S1 (`runState`) | `pilot:typescript-reviewer`, `pilot:rust-reviewer` | [S2](slices/S2.md) |
| S3 Merges and red checks record themselves | 2 | `scripts/send-fact.mjs` (new), `scripts/integrate.mjs`, `scripts/test-cli.mjs`, `scripts/checks-cli.mjs`, `deck/facts.mjs`, `scripts/test/send-fact.test.mjs` (new) | S1 (`deck/facts.mjs`) | `pilot:typescript-reviewer` | [S3](slices/S3.md) |

`links-open` also edits `deck/ui/render-strip.mjs` and `deck/view/status.mjs`: it moves the address rule only, so S2 merges beside it.

## 9. Acceptance evidence

1. On a scratch deck, the Status page of a seeded run in a browser and in Rune: ages, a waiting part with its reason, a quiet agent, a red check, the note.
2. In a real session, 2 crew agents and 1 push appear on the page with no `deck_status` call.
3. `pilot state --ticket <id>` in a terminal says the same.
4. A record from before this opens as it does today.

## 10. Status table

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | built | `feat/run-facts` | – | – | – | 1, 2, 4, 5, 6 |
| S2 | built | `feat/run-facts` | – | – | S1 | 3, 6 |
| S3 | built | `feat/run-facts` | – | – | S1 | 2 |
| Progress recorded by the tools | built, unsigned | `feat/run-facts` | – | – | S2, S3 | 1-6 |
