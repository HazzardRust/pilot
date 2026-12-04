# blocking-bar: blocking questions only with a stated bar; Blocked: steps default to Skip it

## Overview

- **What changes**: A question can hold a run on you only with a `Bar:` line naming its costly class (schema, trust, API, data) and why no safe guess exists; otherwise the deck refuses it, and the asker posts it plain, defaulted at 20 minutes. A permission-refused step (`Blocked:`) closes itself as Skip it after 20 minutes, and the Gate 2 card lists each one.
- **Why**: Overnight, 13 of 21 blocking questions were answered with the default anyway (7452 of 8608 minutes waited); 15 never said why they blocked. Refused steps waited 3903 minutes for a Skip it.
- **What you'll notice**: Fewer waits in the morning; `Skipped:` lines on a Gate 2 card, each a step not run.
- **Can it be undone**: Two-way door. A revert restores the old rule; nothing stored changes shape.

## 1. Problem

Overnight runs stop and wait for the user on questions they then answer with the recommended default. The `blocking` flag rules out the deck's 20-minute default (`deck/store-defaults.mjs:23`), and nothing checks pilot.md's bar for using it (`agents/pilot.md:173-176`): 15 of 21 blocking decisions did not state it, and 13 of 21 were answered with the default (7452 of 8608 min). Ticketed `Blocked:` permission-denial items wait the same way (`hooks/lib/blocked.js:122`): 41 answered, 13 with "Skip it", 3903 min. (Analysis itm_c7105a46dd02, window from 2026-11-16, deck.json plus archives.)

## 2. Spec

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | A stamped poster's blocking question with no body line `Bar: <schema\|trust\|api\|data> — <why no safe assumption>` is refused. The refusal names the four classes and says "else post it plain with recommended; the deck takes it at 20 min". A barred one is stored. *agreed A2* *practitioner: SRE on-call, where a page that wakes someone names its severity class* | deck test through `postItem` with a stamped author | 1 refused with that text, 1 stored |
| 2 | pilot.md no longer says "a co-pilot's is `blocking`" and names the `Bar:` line. | grep on `agents/pilot.md` | 0 hits for the old text, ≥1 `Bar:` |
| 3 | A ticketed `Blocked:` question with no answer from the user closes `Assumed: Skip it (no answer 20 min)` at 20 min, with the deck's reply tagged `default`. | deck test on `defaultsDue` / `takeDefault`, clock mocked | none due at 19 min, 1 due at 20 |
| 4 | *(implied)* A `Blocked:` question that recommends anything but `Skip it` is refused, so the deck's default for a blocked step can only ever be Skip it. *agreed A4* | `blockedShapeGaps` test | 1 refused, the hook's own item passes |
| 5 | *(implied)* A `Blocked:` question the deck will default never yields its ticket. Today the yield and the default both fall due at 20 min, and `takeDefault` does not resume a paused ticket. | `yieldsDue` test | `[]` for a 25-min-old Blocked: question on the co-pilot's ticket |
| 6 | The gate2 card shows one `Skipped: <command> (<item>)` line for each `Blocked:` item on its ticket that the deck closed with its default; one the user answered is not listed. *practitioner: change-advisory board, where a release approval lists what was waived* | render test, then looked at in a browser on a scratch deck | n skipped → n lines; 0 for a user-answered one |
| 7 | *(implied)* pilot.md and pilot-co-pilot.md say a deck Skip it leaves the step undone, with no other command used for its effect, and the evidence it was for reads `skipped <item id>` in the slice report. *agreed A1: Skip only* | read | 1 sentence in each file |
| 8 | No default is ever taken on a gate, a walkthrough, a proposal, `Merging tickets`, the merge-conflict question (`deck/server-wait.mjs:446`) or a barred blocking question. | existing defaults tests green; new test | conflict question and barred question 25 min old → `defaultsDue` `[]` |

## 3. Findings

- `deck/store-defaults.mjs:21-27` `defaultsDue`: a question qualifies only if it is open, `!isBlocking`, has `recommended`, is no proposal, is not titled `Merging tickets`, and has no decided message; it falls due 20 min after `postedAt`. `takeDefault` (:35-47) writes the deck reply `default: true` and the resolution `Assumed: <rec> (no answer 20 min)`, and does not call `resumeIn`.
- `deck/items.mjs:732` `isBlocking`: a question or walkthrough, open, `blocking === true`. It drives `gate2Blockers` (:740), `unansweredBlockers`, the UI's "Assume the default" button (`deck/ui/render-parts.mjs:351`) and the yield.
- `deck/lanes.mjs:16,24-32` `YIELD_MS` = 20 min; `yieldsDue` yields on any unanswered blocking item. On a Blocked: item, the yield and the new default fall due at the same instant.
- `deck/blocked-shape.mjs:14-17` `blockedShapeGaps`: a ticketed `Blocked:` question or walkthrough must be `blocking`. It is called in `postItem` (`deck/store-items.mjs:126`).
- `hooks/lib/blocked.js:105-125` `itemFor`: options `I ran it` / `Skip it`, recommended `Skip it`, `blocking` only when a ticket is found. The post carries no `author`, so it is unstamped. With no ticket it is already plain, so the deck already defaults it at 20 min (ADR 0137 L4).
- `deck/server-wait.mjs:446-450`: the deck's own conflict question is `blocking`, recommended `Done`, has no author, and is posted through `postItem` directly.
- `deck/question-shape.mjs:28` `questionShapeGaps(body, {recommended, author})`: the existing body-line check, author-gated, called in `postItem` at `deck/store-items.mjs:118`. The bar check follows the same pattern, with a wider author gate (L2).
- `deck/store-core.mjs:558-561`: a blocking question needs `ticket` and `recommended`.
- `deck/ui/render-parts.mjs:271-281` `renderAsked`: the gate2's `Waits on:` line, read from `gate2Blockers`. The rune TUI draws no such line.
- Pins: `scripts/test/measure-prompt.test.mjs` pins pilot.md's measured size, so prose edits move it.
- Test fixtures: 58 `blocking: true` across 31 test files; 10 go through `postItem` directly, all without an author, so the author-gated check leaves them unchanged. `moot-resume.test.mjs:26-30` yields on `Blocked:` items that recommend `A` through `postStored`. The skip predicate keys on recommended `Skip it`, so those still yield.
- ADRs: 0137 (a blocked step is a blocking item), 0153 (a blocked yellow ticket yields the lane), 0178 (the pilot closes a blocking question), 0119 (Research: line).

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Default rule (`deck/store-defaults.mjs`) | `defaultable(item) → boolean`, `defaultsDue(items, now)`, `takeDefault(id)` | the "the deck decides this alone" predicate that `defaultsDue` inlined and `yieldsDue` now reads too, including the Blocked: exception | in-process (pure) |
| Blocked-step shape (`deck/blocked-shape.mjs`) | `SKIP_IT`, `isBlockedStep(item)`, `blockedShapeGaps(fields)`, `skippedSteps(items, ticketId)` | the title test, the Skip-it-only gap, the "skipped by the deck" reading | in-process (pure) |
| Question shape (`deck/question-shape.mjs`) | `questionShapeGaps(body, opts)`, `barGaps(body, { blocking, title, author })` | the bar line grammar and its refusal text | in-process (pure) |
| Gate2 card (`deck/ui/render-parts.mjs`) | `renderAsked(item, items)` (internal, through the card render) | the `Skipped:` lines beside `Waits on:` | in-process |

Deletion test: delete `defaultable` and the Blocked: exception has to be repeated in `defaultsDue` and `yieldsDue`, two callers that drift, so it earns its keep (this is the fold, about 10 lines, inside S1). Delete `skippedSteps` and the render has to re-derive "deck-defaulted Blocked:"; it earns its keep. `barGaps` sits beside `questionShapeGaps` in the module that already owns body-line checks on a question. No module was found shallow enough to need a fold slice.

## 4. Ubiquitous language

- **Bar line**: a question body's `Bar: <class> — <why>` line, where the class is one of `schema`, `trust`, `api` or `data`.
- **Stamped poster**: a post whose `author` the deck-author hook set; hooks over HTTP, the deck itself and tests are unstamped.
- **Blocked step**: a `Blocked:` question on a ticket, recommending `Skip it`.
- **Deck skip**: a blocked step the deck closed with its default; the step was not run.
- **Defaultable**: an open item the deck will answer by itself at 20 min.

## 5. Locked decisions

Grilling depth is `every` (itm_85bb8c8bb4a6): each locked decision below goes to the user as an item of its own, and Gate 1 is a walk before the gate1 item.

- **L1** The bar is a body line, not a typed field. This is the codebase pattern (gate1 `Base:`/`Fonts:`, gate2 `Verdict:`, question `Research:`), and the tool schema and pinned shares stay unchanged. Rejected: a `bar` enum field on `deck_post` (it changes the tool JSON every agent's pin counts).
  Answered: Body line (itm_e2637b1c8ba2).
- **L2** The bar is checked in `postItem` through `barGaps`, gated on any stamped author (`author !== undefined`, so `""` from a plain main session counts). This is wider than `questionShapeGaps`, which checks only pilot, architect and QA (`question-shape.mjs:11,29`): the analysts, auditor, lander and teacher also post questions through MCP, and none of them is exempt. Posts that skip it, and why each is safe: (a) `hooks/lib/blocked.js` posts unstamped and sets `blocking` itself; its title is `Blocked:` and S1 holds it to recommend Skip it, so it defaults and never waits on the user beyond 20 min. (b) The deck's conflict question (`server-wait.mjs:446`) is the deck's own fixed text, and spec 8 deliberately keeps it waiting: a merge resolution is the user's work. (c) Tests and a hand `curl` to the HTTP item route are unstamped; a hand poster is the user. Every agent reaches the deck through MCP, which the hook stamps (ADR 0027). Rejected: a check at the `deck_post` tool layer (equivalent, and off the pattern); checking unstamped posts too (the conflict question would need a fake bar line).
  Answered: In the store, every stamped agent (itm_4fe9bb16b9a7).
- **L3** A Blocked: step keeps `blocking: true`, so its gate2 is held for at most 20 min while the step is undone, and `defaultable` carves out the one exception. Rejected: dropping the flag. The existing timer would work unchanged, but a gate2 could then be signed over a step still open.
  Answered: Keep the flag (itm_18b1e17f1bdf).
- **L4** A Blocked: step does not yield (`yieldsDue` skips a defaultable item). The yield would drain the co-pilot just as the default resolves the step. Rejected: `takeDefault` calling `resumeIn` (yields, drains, then resumes: the cost with nothing gained).
  Answered: No yield (itm_9bfc423b23f6).
- **L5** Skipped steps are listed when the gate2 card renders, from the items (`skippedSteps`), not stored in its body. That catches a skip that lands after the gate2 is posted, and the run record is left alone (itm_243f654672af owns it). Rejected: a gate2 refusal requiring `Skipped:` lines (misses late skips, and every poster has to write them).
  Answered: Live on card (itm_45fe03bec87e).
- **L6** No default on any blocking question but a blocked step, ever, including a barred one. The analyst ruled out a long default (an irreversible one would answer itself).
  Answered: Never (itm_fafc787bf368).
- **L7** Security: a deck skip is held to Skip it by A4, routing around it is forbidden in prose (S4), and the Gate 2 card's `Skipped:` list is the backstop. There is no second Sign-off press for a skipped step. Rejected: a separate acknowledgement press per skip.
  Answered: Prose + list, no second Sign off press (itm_1abb70b75260).
- **L8** Nothing a Gate 1 sign-off needs lives only in a slice file.
- The run's ADR is `docs/adr/0252-blocking-bar.md` (ADR 0252). It amends ADR 0137 L4 (a blocked step no longer waits on the user) and ADR 0153 (a blocked step does not yield).

## 6. Assumed decisions

The four spec questions went to the user through main; all four were answered with the default.

- **A1** (spec 7, itm_fcce1e990d1a) After a deck skip: **Skip only**, the default. The slice integrates with its evidence marked `skipped <id>` and Gate 2 lists it. Trade: a slice can land unproven, and only Gate 2 surfaces it. Rejected: Skip and hold, where the slice is not integrated until the user answers (it brings back an overnight wait on that slice). Either answer is prose in S4 alone.
  Answered: Skip only (itm_fcce1e990d1a); evidence reads `skipped <id>`, Gate 2 lists it.
  Verdict: stands — the user chose Skip only on itm_fcce1e990d1a
- **A2** (spec 1, itm_fbeed98babf1) Bar format: **a claim with a class** (`schema|trust|api|data` plus why). Trade: boilerplate still passes the post check, but the class makes it falsifiable in the recount. Rejected: free text (no grammar to refuse on).
  Answered: Claim with class (itm_fbeed98babf1).
  Verdict: stands — the user chose Claim with class on itm_fbeed98babf1
- **A3** (draft line 4, itm_0ffa6836eeed) The after-bar numbers are a **check after landing**, not Gate 2 evidence. Trade: the bar is read after the code lands. Rejected: a replay in the run (the store is the user's machine data, and a replay of the old posts measures the rule, not the behaviour).
  Answered: After landing (itm_0ffa6836eeed); the measure is §9 item 5.
  Verdict: stands — the user chose After landing on itm_0ffa6836eeed; itm_5c42187e60a7 is queued to measure it
- **A4** (spec 4, itm_8469163bcd68) A Blocked: question may recommend **only Skip it**; others are refused. Trade: the pilot cannot hand-post a blocked step with another default. Rejected: allowing it (then the deck's default could be "do it another way").
  Answered: Refuse (itm_8469163bcd68).
  Verdict: stands — the user chose Refuse on itm_8469163bcd68
- red team: walked S1 behaviour 1 against `moot-resume.test.mjs:26-47`. Its `Blocked:` fixtures recommend `A` through `postStored`, so a title-only predicate would stop their yield and break 3 tests. `isBlockedStep` keys on title, ticket and recommended `Skip it`, so they are unchanged.
- red team: walked S2 against the 10 `postItem` blocking fixtures. None passes an author, so the stamped-only gate leaves them. Any that does will be fixed in S2, which owns the test files it touches.
- red team: S1 and S3 both need `blocked-shape.mjs`, so S3 comes after S1 (it reads S1's `isBlockedStep`). S2 and S4 both edit `agents/pilot.md` and the measure pin, so S4 comes after S2. S1's `blockedShapeGaps` now needs `recommended`, so S1 owns the `postItem` call at `store-items.mjs:126`, and S2, which adds `barGaps` beside it, comes after S1. That makes the stem S1 → S2 → S4. No seam is half-built across two slices: `defaultable` and `isBlockedStep` are created in S1 and only read later.
- red team: a Blocked: walkthrough (allowed by `blockedShapeGaps`) has no `recommended`, so it is never defaultable and still waits on the user. That is accepted: the hook never posts one.

## 7. Out of scope

- `pilot stoppers` itself (itm_5c42187e60a7); this run only names it as §9's post-landing tool.
- Deck calls voiding neighbours' auto-mode review (itm_ddbd9b006a99), and process records and the run record (itm_243f654672af).
- The rune TUI's gate2 view; the `deck_post` tool description text.
- Any default on a barred blocking question; changing `DEFAULT_MS` or `YIELD_MS`.

## 8. Slices

Width 2; longest stem 3

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | An unanswered blocked step closes Skip it at 20 min | 3, 4, 5, 8 | `deck/store-defaults.mjs`, `deck/blocked-shape.mjs`, `deck/lanes.mjs`, `deck/store-items.mjs` (:126 call), `deck/test/blocked-default.test.mjs` (new), `deck/test/blocked-shape.test.mjs` | – | `pilot:typescript-reviewer` | [S1](slices/S1.md) |
| S2 | An unbarred blocking question is refused | 1, 2 | `deck/question-shape.mjs`, `deck/store-items.mjs`, `deck/test/blocking-bar.test.mjs` (new), `agents/pilot.md`, `scripts/test/measure-prompt.test.mjs`, `docs/adr/0252-blocking-bar.md` (new) | S1 (`deck/store-items.mjs`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S2](slices/S2.md) |
| S3 | The gate2 card lists each skipped step | 6 | `deck/ui/render-parts.mjs`, `deck/test/gate-render.test.mjs`, `deck/blocked-shape.mjs` (adds `skippedSteps`) | S1 (`deck/blocked-shape.mjs`, `isBlockedStep`) | `pilot:typescript-reviewer` | [S3](slices/S3.md) |
| S4 | A deck skip leaves the step undone | 7 | `agents/pilot.md`, `agents/pilot-co-pilot.md`, `scripts/test/measure-prompt.test.mjs` | S2 (`agents/pilot.md`, the measure pin) | `pilot:security-reviewer` | [S4](slices/S4.md) |
| S5 | The restockList bench bound holds under the full suite | added | `scripts/test/debug-repo.test.mjs` | – | `pilot:typescript-reviewer` | [S5](slices/S5.md) |

S1 is the walking skeleton: hook item → deck rule → timer → deck reply the waiting agent reads. The after-bar minutes measure is §9's post-landing check (A3), not a spec line.

## 9. Acceptance evidence

QA environment (user's answer on itm_91969455280a, "Scratch deck"): a throwaway deck on its own port with a temp `PILOT_DECK_DIR`, never 4321 and never live deck data, its daemon run from the `feat/blocking-bar` worktree. Items are posted with a backdated `postedAt`, and the gate2 card is opened in a browser. On that deck:
1. A stamped blocking question with no `Bar:` line is refused with the four classes named; with `Bar: data — …` it is stored (spec 1). pilot.md reads the new rule (spec 2).
2. A `Blocked:` question on a yellow ticket, backdated 21 min, closes `Assumed: Skip it (no answer 20 min)`, and the ticket does not yield (spec 3, 5). One recommending `I ran it` is refused (spec 4).
3. The conflict question and a barred question, both 25 min old, stay open (spec 8).
4. The gate2 card in a browser shows `Skipped: <command> (<id>)` (spec 6). pilot.md and pilot-co-pilot.md say what a skip means (spec 7).
5. After landing, next window (A3): blocking decision questions answered with their recommended ≤ 2 and their waiting minutes < 10 % of 8608; Blocked: items answered Skip it after 20 min = 0. Read with `pilot stoppers --blocking` (itm_5c42187e60a7) once it lands, otherwise the analyst's lat.mjs over deck.json plus archives, numbers quoted on the ticket. *practitioner: the analyst's recount at the new cutoff*

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | integrated | – | – | – | – | 3, 4, 5, 8 |
| S2 | integrated | – | – | – | S1 | 1, 2 |
| S3 | integrated | – | – | – | S1 | 6 |
| S4 | integrated | – | – | – | S2 | 7 |
| S5 | integrated | – | – | – | – | added |
| blocking-bar | in QA | feat/blocking-bar | – | – | S1, S2, S3, S4, S5 | 1-8 |
