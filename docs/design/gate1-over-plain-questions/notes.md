# gate1-over-plain-questions: design notes (paused before architecture.md)

Ticket itm_7024e9e9c188. Merge thread itm_c188f3ed92b1 resolved: merged none.
Paused at the user's request on 2026-12-04, before the first findings message and any question.

## Findings (paths at origin/hazzardrust-pilot 54bbe5ca)

| What | Where |
| --- | --- |
| Post hold for gate1/signoff/gate2 | `deck/store-core.mjs:583` `refuseOverOpenQuestions`; gate1 = ticket's + unticketed open questions in repo, signoff = every open question in repo, gate2 = `gate2Blockers` |
| What holds | `deck/items.mjs:727` `holdsGates` (open non-proposal question, plain or blocking); `:732` `isBlocking`; `:740` `gate2Blockers` |
| Press hold, gate2 only | `deck/store-items.mjs:637` `refuseSignOffBlocked`, called on the press in `addReply` (:329) and on the close in `resolveItem` (:577, "Sign off pressed before a question was posted still waits", QA F1) |
| Press route | `deck/server-routes.mjs:256` calls `addReply`; a DeckRefusal reaches the page as press feedback |
| "Waits on:" render, gate2 only | `deck/ui/render-parts.mjs:272` `renderAsked`, from `gate2Blockers`, shows "(answered, waiting on the pilot)" |
| Plain-question timer | `deck/store-defaults.mjs:22` `defaultable`: needs `recommended`; a user-answered or reopened one is never defaulted, so it stays open until its owner (the pilot) closes it |
| Verdict grammar | `scripts/verdicts.mjs:12`: `stands[ — why]` or `overturned: why`; `deck/store-tickets.mjs:320` `recordVerdicts` checks no open questions. "Assumed" fits as `stands — assumed: <default>, <id> open`, no grammar change |
| Signed gate1 writes the plan | `deck/store-items.mjs:590` `planOf(item)`: a press on an older open gate1 signs its sha. No rule supersedes an older open gate1 (handoffs have one, :178) |
| Prose | `agents/pilot.md:382` "Once every question thread of the ticket is closed"; `agents/pilot-architect.md:152` "once every question thread is closed"; `deck/tools.mjs:143-144` deck_post description "Refused: a signoff or gate1 over an open question here" |
| Old-rule tests | `deck/test/spec-gate.test.mjs` (5 tests at :63-106) assert the plain hold; they turn red by design |
| Experiment script | `C:/Users/jrylk/AppData/Local/Temp/claude/s/172166377310/scratchpad/exp-k1.mjs` still exists (23 lines, `postItem` signoff over a plain question); copy before it is cleared |

## Constraints measured

| Constraint | Measured |
| --- | --- |
| pilot prompt pin | own share 12805.75 = pin (`scripts/test/measure-prompt.test.mjs:108`), headroom 0 |
| architect prompt pin | 10885.75 = pin (`:128`), headroom 0; deck_post schema text counts in both |
| deck 800-line bar | `deck/test/facades.test.mjs:19`: store-core.mjs 799 lines (headroom 0), items.mjs 798 (1), store-items.mjs 795 (4) |

## Design direction (not yet argued in an artefact)

- New pure module `deck/gate-holds.mjs`: `gateHolds(items, {kind, repo, ticket}) -> { post: string[], press: string[] }`. gate2: post = press = `gate2Blockers`. gate1: press = today's gate1 set (ticket's + unticketed), post = press filtered by `isBlocking`. signoff: press = every open question in repo, post = its blocking ones. Read by `refuseOverOpenQuestions` (post), `refuseSignOffBlocked` generalised to gate1/signoff (press and close), `renderAsked` (Waits on: with each question's default, or "no default"). Relieves the line bars.
- Press waits for open (not merely unanswered) questions: an answer overriding a default must reach the plan before the press (analyst's M2).
- Unticketed questions move from holding the gate1 post to holding its press (same set as today).
- Likely assumed A1: a gate1 posted on a ticket supersedes its older open gate1 (closed `superseded by <id>`, unsigned), so an override answered after the post cannot be signed at the stale sha. Rejected: pilot asks the user to Dismiss the stale gate1.
- Prose: pilot.md handover and architect step 152 wait for blocking questions only; plain open ones get `stands — assumed: …`; the pilot owns an override answered after the gate1. Pin raise allowed with a commit reason (ADR 0251) if removal cannot pay.
- New ADR amending ADR 0029 (agreement waits, not the post).

## Left to do

Findings message to `main` (spec first), architecture.md with slices (likely S1 gate-holds + post/press/render in deck, S2 supersede, S3 prose + ADR + tools.mjs text), red team, check-slices, questions for A‹n›, brief.md, then the routine red on verdicts.
