# gate1-over-plain-questions: Gate 1 posts over plain questions; the press waits

## Overview

- **What changes**: Gate 1 can go up while plain questions on its ticket are open. Its card lists each with its default. Sign off refuses, naming them, until they close. A blocking question still holds the post.
- **Why**: The hold sat on the post, so agents idled until the 20-minute default. In 88 of 182 timer windows, the gate step came within 5 minutes of the close.
- **What you'll notice**: Gate 1 arrives while a question counts down. A revised Gate 1 replaces the older open one.
- **Can it be undone**: Two-way door. A revert brings back the post hold. Nothing stored changes shape.

## 1. Problem

A plain question holds its ticket's gate1 or signoff post until the 20-minute timer closes it (`deck/store-core.mjs:583` `refuseOverOpenQuestions`, ADR 0029; `agents/pilot.md:382` "The handover is two calls"). The pilot and the architect therefore wait on the timer instead of posting, then post within a minute of the close. The user approved moving the hold from the post to the press for plain questions (proposal itm_7a4d04ff691b, "Yes"). Must hold (analysis M1–M3): no gate pressed over an unanswered question; the user's answer lands before the gate it bears on; at most 150 lines a slice.

## 2. Spec

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | A gate1 or signoff posted while its ticket has only plain questions open is posted, and its card names each open plain question in its press set with its default (`(default: <recommended>)`, `(no default)` without one). | `exp-k1.mjs` (copied to `docs/design/gate1-over-plain-questions/exp-k1.mjs`) on a temp `PILOT_DECK_DIR` prints `signoff with question OPEN POSTED` (before: `REFUSED`); a deck test red before, green after; a render test. *practitioner: merge-queue designer — required checks block the merge, not opening the PR, and are listed on it* | 1 post accepted; 2 of 2 questions named with defaults on the card |
| 2 | An open blocking question still refuses the gate1 or signoff post. | `exp-k1.mjs` with `blocking: true` prints `REFUSED`; a deck test. | 1 refusal naming the question |
| 3 | The Sign-off press on a gate1 or signoff is refused while a question in its press set is open, naming it, and accepted once it closes; the signed close is refused likewise, so a plan is never written over an open question. An ADR amends ADR 0029: the agreement waits, not the post. | Deck tests: press refused with the question open (message names its id), accepted after it closes; a press made before a question was posted still cannot close the gate1; the ADR file. | 1 refused, 1 accepted press; 1 refused close |
| 4 | `agents/pilot.md`'s handover and the architect's verdict step wait for blocking questions only; a verdict on an A‹n› whose plain question is still open reads `stands — assumed: <default>, <id> open`. | The definitions' diff; the prompt-pin tests green; on the next runs the logbook's `next.js` method shows timer windows ending in a gate step ≤5 min after close falling from 88/182 toward 0. *practitioner: the analyst's measure, rerun on the fix* | 2 definitions; pins green; next.js count after |
| 5 | *(added, assumed A1)* A gate1 posted on a ticket closes that ticket's older open gate1 as `superseded by <id>` in the same write, so a default overridden after the post cannot be signed at the stale sha. *practitioner: code-review host — a new push dismisses stale approvals* | A deck test: two gate1s on one ticket, the first reads closed `superseded by <second>`; another ticket's gate1 untouched. | 1 closed, 1 untouched |

## 3. Findings

All at the merged tip 7595f86a (base aeb845f9).

| What | Where |
| --- | --- |
| Post hold, gate1/signoff/gate2 | `deck/store-core.mjs:583` `refuseOverOpenQuestions`: gate2 → `gate2Blockers`; gate1 → `holdsGates` in repo, ticket's or unticketed; signoff → every `holdsGates` in repo. Called from `postItem`, `deck/store-items.mjs:166` |
| What holds | `deck/items.mjs:727` `holdsGates` (open non-proposal question); `:732` `isBlocking` (needs a ticket, so an unticketed question is always plain); `:740` `gate2Blockers` |
| Press hold, gate2 only | `deck/store-items.mjs:637` `refuseSignOffBlocked`, called on the press in `addReply` (:329) and on the signed close in `resolveItem` (:577, QA F1) |
| Signed gate1 writes the plan | `deck/store-items.mjs:590-593`: the close of a signed gate1 turns the ticket yellow with `planOf(item)` |
| Press route | `deck/server-routes.mjs:256` → `addReply`; a `DeckRefusal` reaches the page as press feedback |
| Waits on render, gate2 only | `deck/ui/render-parts.mjs:272` `renderAsked`, from `gate2Blockers` |
| Supersede precedent | `deck/store-items.mjs:178-179`: a hand-off closes its directory's older open one `superseded by <id>`; no gate1 rule exists, and an agent cannot close an unsigned gate (`:568`) |
| Plain timer | `deck/store-defaults.mjs:22` `defaultable`: a plain question with `recommended`, never one the user answered, closes after 20 min |
| Verdicts | `deck/store-tickets.mjs:318` `recordVerdicts` checks no open questions (the earlier notes were wrong); `scripts/verdicts.mjs:12` grammar `stands[ — why]` carries "assumed" as the why |
| Prose | `agents/pilot.md:382`, `agents/pilot-architect.md:152`, `deck/tools.mjs:143-144` deck_post "Refused: a signoff or gate1 over an open question here" |
| Old-rule tests | `deck/test/spec-gate.test.mjs:67-90`, `deck/test/blocking.test.mjs:60`, `deck/test/proposal.test.mjs:72` assert the plain post hold; they flip by design |
| Line bars | `deck/test/facades.test.mjs:19` 800 lines: store-core 799, items 798, store-items 795 |
| Prompt pins | `scripts/test/measure-prompt.test.mjs:108` pilot 12805.75, `:128` architect 10885.75, both at the pin; `deck_post`'s description counts in both (chars / 4) |

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Gate holds (`deck/gate-holds.mjs`, new) | `gateHolds(items, { kind, repo, ticket }) → { post: string[], press: string[] }`; `olderGate1s(items, gate1) → Item[]` (S3) | which questions hold a gate's post and which its press, for gate1, signoff and gate2; read by the post refusal, the press and close refusal, and the card | in-process (pure) |
| Post refusal (`store-core.mjs` `refuseOverOpenQuestions`) | unchanged signature; reads `gateHolds(...).post` | the gate1/signoff set it computed inline (net lines removed) | in-process |
| Press refusal (`store-items.mjs` `refuseSignOffBlocked`) | unchanged signature, any gated kind; reads `gateHolds(...).press` | the gate2-only branch | in-process |
| Card (`render-parts.mjs` `renderAsked`) | unchanged; gate1/signoff/gate2 | the gate2-only branch; each question's default | in-process |

Deletion test: removing `gateHolds` puts the gate1/signoff/gate2 rule back in three callers that must agree (post, press, card); it earns its keep. `holdsGates` and `gate2Blockers` survive as its inputs. No fold of existing code ships alone: the seam arrives with S1's behaviour.

## 4. Ubiquitous language

- **plain question**: an open question not marked `blocking`, closed by its default after 20 min unless the user answered it.
- **post set**: the questions that refuse a gate's post; for gate1 and signoff, the blocking ones only.
- **press set**: the questions that refuse a gate's Sign-off press and its signed close; for gate1 its ticket's and every unticketed open question in the directory, for signoff every open question there, for gate2 its post set.
- **superseded gate1**: an older open gate1 closed by its ticket's newer one.

## 5. Locked decisions

- **L1** Grilling depth is *forks*, assumed (deck default after 20 min on itm_35ef5d7a0005). Rejected: *every*, a walk per decision.
- **L2** The plain-question hold moves from the post to the press; the post keeps the blocking hold. Rationale: the poster stops idling, M1 still holds. Rejected: a 10-minute timer (halves the idle, keeps it); closing questions at the post (fails M2).
- **L3** The press waits for an *open* question, not merely an unanswered one: an answer that overrides a default must reach the plan before the press (M2). Rejected: release the press on any user answer.
- **L4** One pure seam, `gateHolds`, read by post, press, close and card, as `gate2Blockers` is for gate2 (yellow-lane L3). Rationale: one rule cannot drift, and store-core has 0 spare lines. Rejected: edit each site in place.
- **L5** The press set equals today's post set (gate1: its ticket's and unticketed; signoff: every open in the directory). Rejected: narrowing it, which would change what ADR 0029 holds.
- **L6** The card names the waited-on questions; the poster's body is not checked for them. Rationale: no prompt words, the user reads the card. Rejected: refuse a gate1 body that omits them.
- **L7** Verdict grammar unchanged; "assumed" rides in the `stands — <why>`. Rejected: a new `assumed` verdict form (parser, deck and both definitions change).
- **L8** Prose rewords are net-zero first; a pin raise only with its reason in the commit (ADR 0251), word counts named in S4.
- **L9** The run's ADR is `docs/adr/NNNN-gate1-over-plain-questions.md` (ADR NNNN), amending ADR 0029.

## 6. Assumed decisions

- **A1** *(question itm_876cb726d2a8)* A gate1 posted on a ticket supersedes its older open gate1, closed `superseded by <id>` in the same write, signed or not (an unclosed press never moved the ticket). Default: supersede. Tradeoff: one more deck rule; two open gate1s per ticket become impossible. Rejected: the user Dismisses the stale gate1 by hand (a click per override, and a mis-press signs the old plan). S3 is droppable without touching S1, S2 or S4.
  Settled: the deck closed itm_876cb726d2a8 `Assumed: Supersede (no answer 20 min)`; the default stands.
  Verdict: stands — assumed: Supersede, the deck default on itm_876cb726d2a8 after 20 min; no queued ticket keeps two gate1s open on one ticket
- red team: S1's first behaviour walked against `store-items.mjs`: the press refusal runs in `addReply` (:329) *and* the signed close in `resolveItem` (:577); a slice changing only one leaves a gate1 closable over an open question. S1 owns both call sites and a test for each.
- red team: S2 and S1 would each half-build "which questions a gate1 waits on" if S2 recomputed it; S2 reads only S1's `gateHolds(...).press`.
- red team: S1's `deck_post` description reword changes both pinned shares; `"over an open question here"` → `"over a blocking question"` is 2 chars shorter, so S1 stays under the pins without S4.
- red team: `refuseOverOpenQuestions` is store-core's; a new import there with 0 spare lines is paid by deleting the inline gate1/signoff filter (about 6 lines out, 2 in).

## 7. Out of scope

- The 20-minute timer's length and when questions are posted (analysis F3, F6).
- gate2's rule (unchanged: post set = press set = `gate2Blockers`).
- The verdict parser and `recordVerdicts`.
- Re-running the logbook's `next.js` measure; it is read on the next runs, not in this one.

## 8. Slices

Width 3; longest stem 2

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | A gate1 posts over a plain question and its press waits | 1, 2, 3 | `deck/gate-holds.mjs` (new), `deck/store-core.mjs`, `deck/store-items.mjs`, `deck/tools.mjs`, `deck/test/gate-holds.test.mjs` (new), `deck/test/spec-gate.test.mjs`, `deck/test/blocking.test.mjs`, `deck/test/proposal.test.mjs`, `docs/design/gate1-over-plain-questions/exp-k1.mjs` (new) | – | `pilot:typescript-reviewer` | [S1](slices/S1.md) |
| S2 | The gate1 card names what its Sign off waits on | 1 | `deck/ui/render-parts.mjs`, `deck/test/gate-render.test.mjs` | S1 (`gateHolds`) | `pilot:typescript-reviewer` | [S2](slices/S2.md) |
| S3 | A revised gate1 supersedes the older one | 5 | `deck/gate-holds.mjs`, `deck/store-items.mjs`, `deck/test/gate1-supersede.test.mjs` (new) | S1 (`deck/gate-holds.mjs`, `deck/store-items.mjs`) | `pilot:typescript-reviewer` | [S3](slices/S3.md) |
| S4 | The pilot and architect hand over without waiting on plain questions | 3, 4 | `agents/pilot.md`, `agents/pilot-architect.md`, `scripts/test/measure-prompt.test.mjs`, `docs/adr/NNNN-gate1-over-plain-questions.md` (new), `docs/adr/0029-the-spec-and-signoff-gate-lives-in-the-daemon.md`, `docs/adr/README.md` | – | `pilot:security-reviewer`, `pilot:typescript-reviewer` | [S4](slices/S4.md) |

S1 is the walking skeleton: post, press and close all read the new seam. S4 shares no file or seam with S1 (the prose describes the rule, the slices integrate before the feature lands).

## 9. Acceptance evidence

1. `PILOT_DECK_DIR=<temp> node docs/design/gate1-over-plain-questions/exp-k1.mjs <tree> <tree>` prints `signoff with question OPEN POSTED`; with `blocking: true`, `REFUSED` (spec 1, 2).
2. On a scratch deck, a gate1 card lists `Waits on: <question> (default: A)`; pressing Sign off shows the refusal naming it; after the question closes, Sign off is taken (spec 1, 3).
3. A second gate1 on the same ticket leaves the first closed `superseded by <id>` (spec 5).
4. `git diff` of `agents/pilot.md` and `agents/pilot-architect.md`; `npm test` green with the pins (spec 4); the ADR file.

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1, 2, 3 |
| S2 | planned | – | – | – | S1 | 1 |
| S3 | planned | – | – | – | S1 | 5 |
| S4 | planned | – | – | – | – | 3, 4 |
| gate1-over-plain-questions | planned | feat/gate1-over-plain-questions | – | – | S1, S2, S3, S4 | 1-5 |
