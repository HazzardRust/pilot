# stuck-stash: a stuck ticket stashes, its threads stay open and on home

## Overview

- **What changes**: A ticket stuck 20 min on an item you have not answered is stashed. Its lane takes the next ticket. The item stays open, as a card on home. Your last answer puts the ticket back at the head of its lane. A refused step that would leave work owed no longer offers Skip it. `pilot wait` prints a deck default as `DEFAULT`.
- **Why**: Of 15 steps the deck skipped, 8 left work owed, two of them worktree teardowns. Questions on other tickets sit in a closed fold while their default runs (#235).
- **What you'll notice**: After a long gap, every open question is a card on home. The lanes moved on around the stuck tickets. Answering the cards restarts them.
- **Can it be undone**: Two-way door. A stash is a `paused` mark and a cleared `live`. A revert reads a stashed green ticket as paused; a stashed red one reads as a red ticket that is not live, which its lane may take again.

## 1. Problem

When the user leaves the deck for a long time, a ticket that hits a blocking question or a refused step is moved past it by the 20-minute timer, which skips or defaults the item. The user returns to half-done work with the items that stopped it folded under tickets not in hand, and has to ask why things stopped. The skip was built for items that were not really blocking, and is now applied where skipping leaves debt. Wanted: a stuck ticket is stashed and frees its lane, its items stay open as cards on home, and answering all of them unblocks everything (itm_372b59ffc46b).

## 2. Spec

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | A ticket in any lane (planning red, concluding green, co-pilot yellow) whose open blocking question or walkthrough has no user message and no default 20 min past `postedAt` is stashed: `paused` set, `live` cleared, its lane's next is granted; the item gets no resolution. Yellow keeps today's drain first (ADR 0187 L6). | deck test, clock mocked | red and green backdated 21 min → stashed, `nextTicketOf` names the next, 0 resolutions; 19 min → 0 stashed |
| 2 | Every open question and walkthrough is a home card whatever ticket it names and whichever is in hand; only threads that ask nothing (reports) still fold. *assumed A3* | render test; the run's walkthrough, home after a long gap | a question on a queued red ticket → 1 card, fold 0 |
| 3 | The answer (or pilot close) that clears a stashed ticket's last unanswered blocking item puts it at the head of its own stage and writes a `Resumed <id>` deck line the pilot's wait prints. | deck test | last answer → ticket first in its queue, 1 `Resumed` line with a `seq`; an earlier answer → 0 |
| 4 | #235: no question folds (line 2), so the 20-min clock only runs on a card; it still starts at `postedAt`, so a deck nobody has open does not stop it. `pilot wait` prints a deck default as `DEFAULT <id> "<title>"`, never `REPLY`. #235 closed by the landing. | wait test; fold test | default reply → 1 `DEFAULT` line, 0 `REPLY` |
| 5 | A ticketed `Blocked:` step offers Skip it only when every segment of its command is check-only (`CHECK_ONLY`); otherwise it is posted with no Skip it and no `recommended`, never defaults, and its ticket stashes (line 1). Cases: itm_0eeb32ba37ce (QA teardown: `rmdir`, `git checkout --`, `pilot worktrees remove`), itm_0fea44dacd14 (`pilot worktrees prune`). *assumed A2* | deck test on both commands; post-landing recount | both → options `[I ran it]`, `defaultsDue` `[]` at 25 min, `yieldsDue` names it; jscpd/madge → Skip it kept |
| 6 | A plain question with `recommended` keeps its 20-min default. | existing tests | `default-taken.test.mjs`, `blocked-default.test.mjs` green |
| 7 | *(implied, practitioner: SRE on-call — an unacknowledged page escalates, it never auto-resolves)* In the first week after landing, no `Blocked:` item whose command is not check-only closes `Assumed: Skip it`. | recount over `~/.claude/pilot/deck.json`, the store the 15 above came from | 0 (was 8 of 15) |

## 3. Findings

- **Yield, yellow only**: `deck/lanes.mjs:25` `yieldsDue` names only the live co-pilot's held yellow ticket; `deck/server-wait.mjs:494` `armYields` arms it; `deck/store-tickets.mjs:366` `yieldTicket` marks `yielding` and writes `Yielding <id>` on the question; `:450` `finishYieldIn` flips it green with `paused` on the co-pilot's release.
- **Red and green hold their lane forever**: `liveTicketOf` (`deck/items.mjs:553`) keeps `live` regardless of open items, and `nextTicketOf` (`:620`) prefers a ticket an open question names, so a blocked red ticket is pulled to the front.
- **Paused**: `isPaused` (`deck/items.mjs:604`) requires green; `nextTicketOf` and `refusePaused` (`deck/store-tickets.mjs:143`) skip it; `isBehind` (`:672`) never folds its threads.
- **Resume**: `resumeIn` (`deck/store-items.mjs:787`) runs inside `addReply` (`:348`) and a pilot close (`:599`); it returns the ticket to the yellow head and tells nobody.
- **Defaults**: `defaultable` (`deck/store-defaults.mjs:22`) defaults a blocking item only when `isBlockedStep` (`deck/blocked-shape.mjs:34`: `Blocked:` title, ticket, `recommended === 'Skip it'`). One with no `recommended` already waits (blocked-shape.mjs:23). `armDefaults` (`server-wait.mjs:567`) starts the clock at `postedAt`; nothing reads the fold.
- **Blocked posts**: `hooks/lib/blocked.js:105` `itemFor` always sets options `[I ran it, Skip it]`, `recommended: Skip it`; the full command is the body's `Command:` line (600 chars), the title only 80. The pilot posts its own `Blocked:` steps too (`agents/pilot.md:162`). Both pass `postItem` (`deck/store-items.mjs:133`).
- **Fold**: `deck/status.mjs:498` `OWED_KINDS`, `:499` `isFolded`, `:507` `shownOf`, `:515` `foldedOf`; home at `deck/ui/render-pages.mjs:277`; `deck/view/queue.mjs:81` calls the same two, so the TUI inherits.
- **Wait**: `deck/wait.mjs:125` `printed(reply)` ignores `default`; `handsTo` (`deck/items.mjs:404`) hands a default to its owner, so the line reaches pilot and crew alike. No agent prose parses `REPLY`.
- **Size bar**: `deck/store-items.mjs` 799 and `deck/server-wait.mjs` 799 lines against the 800 bar (`deck/test/facades.test.mjs:19`): any growth there needs a fold.
- **Store data** (read only, 2026-12-07): 15 `Assumed: Skip it`; owed 8 (worktree remove/prune ×2, `gh pr merge` ×2, `gh workflow run`, `pilot integrate`, Agent spawn ×2), none 5 (jscpd, madge, action-validator), unknown 2 (title is a tool name).

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Blocked-step shape (`deck/blocked-shape.mjs`) | `CHECK_ONLY`, `skipLeavesNothing(command)`, `blockedStepFields(fields)`, existing `isBlockedStep`, `blockedShapeGaps` | the Skip-it decision, once for hook and pilot posts | in-process (pure) |
| Stash (`deck/stash.mjs`, new) | `stashesDue(deck)`, `fireStash(question, due)`, `stashTicket(id, question)`, `resumeIn(deck, question)` | `resumeIn` out of `store-items.mjs`; `armYields`' due computation out of `server-wait.mjs`; the red/green rule | local-substitutable (store under a temp `PILOT_DECK_DIR`) |
| Fold rule (`deck/status.mjs`) | `isFolded(item, behind)`, `shownOf`, `foldedOf` | which kinds fold | in-process (pure) |
| Wait print (`deck/wait.mjs`) | `printed(reply)` | the `DEFAULT` spelling | in-process (pure) |

Deletion test: `yieldsDue` stays (the yellow drain differs from a red/green stash); `resumeIn` in `store-items.mjs` is placed by accident of history, so it moves; `defaultable` is unchanged, since a step with no `recommended` already falls out of it.

## 4. Ubiquitous language

- **Stash**: the deck's move of a stuck ticket off its lane: `paused` set, `live` cleared, items left open. For yellow it is the existing yield then release.
- **Stuck**: a ticket with an open blocking question or walkthrough, no user message, no default, 20 min past `postedAt`.
- **Debt step**: a `Blocked:` step whose command has a segment not in `CHECK_ONLY`; skipping it leaves work owed.
- **Check-only command**: one whose every segment only reads or measures (`CHECK_ONLY`).
- **Resume**: the stashed ticket's return to its own stage's head once its last blocking item is answered.

## 5. Locked decisions

- **L1 Stash is the existing `paused` mark, widened to every stage**, with `paused.resume` naming the stage to return to (absent reads `yellow`, today's yields). Rejected: a new `stashed` state (a state migration for what a mark says).
- **L2 The Skip-it decision is the deck's, at post**, through `blockedStepFields` in `postItem`, so the hook and the pilot's own `Blocked:` posts obey one rule. Rejected: classifying in `hooks/lib/blocked.js` (CommonJS, and misses the pilot's posts); refusing a debt post (the hook fails open, so the step would vanish).
- **L3 The resume tells the pilot** with a `Resumed <id>` deck line on the ticket's thread, which `handsTo` gives the pilot. Rejected: relying on the lane refusal alone (it fires only on the pilot's next wait, and says nothing of why).
- **L4 Arming folds into the stash seam**: `server-wait.mjs` calls `armOneShots(yieldTimers, stashesDue(), fireStash, …)`, as `crewWaitsDue` does, so the 800 bar holds. Rejected: a second arm function there (802 lines).
- **L5 Base `hazzardrust-pilot`** (see A1). The run's ADR is `docs/adr/NNNN-stuck-stash.md` (ADR NNNN), amending ADR 0252 L3-L5, ADR 0204 L8 and ADR 0153 L5.

## 6. Assumed decisions

- **A1** Base: `hazzardrust-pilot` (eac5bfbf, Gate CI green), not `feat/handoff-trace` (red on all three gate legs, parked on the user's decision). Trade: if handoff-trace lands first, this run merges it in; its overlap is `deck/server-tools.mjs` and `deck/trace.mjs`, neither owned here. Rejected: the red base, which the deck refused a gate1 on in statusline-token-count A1.
  Verdict: stands — feat/handoff-trace is parked red on the user; the deck refused statusline-token-count's gate1 on that inherited red
- **A2** Skip it kept only for an allowlist of check-only commands (`cd`, `ls`, `cat`, `head`, `tail`, `wc`, `grep`, `npx jscpd|madge|@action-validator/cli`), narrowed per itm_762dbb5901b1 from one that also held `rg`, `git status|log|diff|show|rev-parse`, `npx eslint|tsc --noEmit`, `node --test`, `npm test` and `pilot test` with per-flag rules; every other command, and a bare tool name (`Agent`, `PowerShell`), is a debt step. Trade: more stashes, each now cheap since the lane frees. Rejected: a debt denylist (a miss is silent debt, the complaint itself).
  Verdict: stands — the user's complaint is debt skipped silently, and a denylist's miss is that again; a stash is cheap once the lane frees
- **A3** (itm_22be643c76cd) Questions and walkthroughs never fold; reports of tickets not in hand still fold. Amends ADR 0204 L8. Trade: home grows by other tickets' open questions. Rejected: nothing folds (the full listing L8 refused).
  Verdict: stands — assumed: questions and walkthroughs never fold, reports still fold, itm_22be643c76cd open
- **A4** A red or green stash needs no drain: the deck clears `live` in the stash write, writes `Stashed <id>` on the question, and the stashed architect or QA keeps its background wait and takes the answer. Trade: a stashed ticket's agent stays alive beside the next ticket's (counted in the budget). Rejected: a drain like yellow's (no co-pilot to drain; the pilot would have to stop an agent the deck cannot reach).
  Verdict: stands — no co-pilot holds a red or green ticket, and no queued ticket adds one to drain

## 7. Out of scope

- Changing `DEFAULT_MS` or `YIELD_MS`; a default on a barred blocking question.
- The gate2 card's `Skipped:` list (unchanged; a debt step is never skipped so never listed).
- Cleaning the 7 worktrees itm_0fea44dacd14 left; the hand-off count view (itm_4ef9baea51dd).
- Stopping an agent from the deck.

## 8. Slices

Width 3; longest stem 3

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | A refused cleanup step offers no Skip it and stashes its ticket | 5, 6, 7 | `deck/blocked-shape.mjs`, `deck/store-items.mjs` (:133 call), `hooks/lib/blocked.js` (body line), `deck/test/blocked-debt.test.mjs` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |
| S2 | An answered stashed ticket resumes and tells the pilot | 3 | `deck/stash.mjs` (new), `deck/store-items.mjs` (resumeIn out), `deck/server-wait.mjs` (armYields), `deck/test/stash-resume.test.mjs` (new) | S1 (`deck/store-items.mjs`) | `pilot:typescript-reviewer` | [S2](slices/S2.md) |
| S3 | A stuck red or green ticket stashes and frees its lane | 1 | `deck/stash.mjs`, `deck/items.mjs` (`isPaused`), `agents/pilot.md`, `scripts/test/measure-prompt.test.mjs`, `docs/adr/NNNN-stuck-stash.md` (new), `deck/test/stash.test.mjs` (new) | S2 (`deck/stash.mjs`, `resumeIn`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S3](slices/S3.md) |
| S4 | Every open question and walkthrough is a home card | 2, 4 | `deck/status.mjs`, `deck/test/nothing-hidden.test.mjs` | – | `pilot:typescript-reviewer` | [S4](slices/S4.md) |
| S5 | `pilot wait` prints a deck default as DEFAULT | 4 | `deck/wait.mjs`, `deck/test/wait-default.test.mjs` (new) | – | `pilot:typescript-reviewer` | [S5](slices/S5.md) |

S1 is the walking skeleton: hook item → `postItem` rule → no default → the existing yield → paused, on a real cleanup command. Line 7 is §9's post-landing recount, delivered by S1's rule.

- red team: S2's first cut had `stashesDue()` read the store itself; `store-one-read.test.mjs:61` pins `armYields` to one snapshot read, so it takes `(items, coPilots)` and stays pure.
- red team: S1's rule runs in `postItem` only; `blocked-default.test.mjs` posts through `postStored` (:51), so its `npm publish` fixture keeps defaulting and the suite stays unedited. `blocking-bar.test.mjs:61` posts `npm publish` through `postItem` and asserts only `blocking`, so it holds too.
- red team: S3's `stashesDue` would re-stash a ticket a yellow yield already left green and paused; it skips any `isPaused` ticket and any landing one (behaviour 2).
- red team: S1 and S2 both edit `deck/store-items.mjs` at the 800 bar; S2 comes after S1, and S2's move of `resumeIn` frees ~13 lines for nothing else.
- red team: S4 and S3 meet at `isBehind` (a paused ticket is never behind); S4 does not touch it, so no `after` is drawn.

## 9. Acceptance evidence

1. On a scratch deck, a `Blocked: pilot worktrees prune --run x` card shows only `I ran it`; at 21 min its yellow ticket yields and reads paused, the card still open (spec 5, 1).
2. A red ticket with a blocking question backdated 21 min reads stashed; the planning lane names the next red ticket (spec 1).
3. Home with a question on a queued ticket: it is a card; the fold holds only reports (spec 2, 4).
4. Answering the last card: the ticket is at its lane's head, and the pilot's `pilot wait` prints `Resumed <id>` (spec 3).
5. A plain question left 20 min: `pilot wait` prints `DEFAULT <id> "<title>"` (spec 4, 6).
6. After landing, a week's recount: `Blocked:` items with a non-check-only command closed `Assumed: Skip it` = 0 (spec 7).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 5, 6, 7 |
| S2 | planned | – | – | – | S1 | 3 |
| S3 | planned | – | – | – | S2 | 1 |
| S4 | planned | – | – | – | – | 2, 4 |
| S5 | planned | – | – | – | – | 4 |
| stuck-stash | planned | feat/stuck-stash | – | – | S1, S2, S3, S4, S5 | 1-7 |
