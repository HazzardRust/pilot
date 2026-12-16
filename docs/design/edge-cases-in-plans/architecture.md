# edge-cases-in-plans: every plan lists its edge cases; the architect sizes tickets

Ticket `itm_968fdd8afead` (merged `itm_3e6990337321`) · base `hazzardrust-pilot` (db4ac414) · ADR NNNN

## Overview

- **What changes**: Every plan gets a table of its edge cases: what can go wrong, where the person sees it, what it says, what they can do next. A plan with a gap in it is turned away before you sign, as is a final sign-off request that skips a row. Tickets carry no size guessed before the code is read.
- **Why**: Plans missed cases such as "two sessions open at once"; the status line broke on that. An early size guess pulled the plan: a 5-slice guess was 1 slice.
- **What you'll notice**: An "Edge cases" table in every plan and its PR, and one result per row in the test report. Queued tickets read "sized at Gate 1" until the plan is signed.
- **Can it be undone**: Two-way door. Plans signed before this keep working; old ticket sizes stay stored and are not shown.

## 1. Problem

The user: "what happens when a user uploads an unsupported file? what feedback are they given?" `agents/pilot-architect.md` never says
"edge case"; its design tree (:107-110) names only "failure and partial failure". The status line read one shared file when several
sessions and decks were open, a case nobody listed. Separately: "your say has strong impact on what a ticket ends up looking like ...
it would cause a fitting bias on the architect". The pilot's slice guess reaches the architect through the ticket row and `pilot tickets`.

## 2. Spec

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | The architect searches every spec line through 8 named categories: unsupported input, at and past a limit, empty, repeated, interrupted mid-action, failure halfway, more than one at once, old data or an older version (*assumed A1*; practitioner: test design, boundary values). | Read: the categories in one skill file, named once; a plan on the changed plugin has a §2.1 table whose rows each name 1 of the 8. |
| 2 | Each edge case says what the user sees: where it shows, what it says, what they can do next (*assumed A2*: the user is whoever meets it). | Test through `edgeCaseGaps`: 3 of 3 fixtures with one empty feedback cell refused by check-slices and by the deck at gate1, naming row and column. |
| 3 | Gate 1 shows the table, each row tied to a spec line and a slice. | Look: the feature PR a gate1 opens carries §2.1 (it carries all of §2, `scripts/feature-pr.mjs:70-85`); 0 rows without a spec line or slice. |
| 4 | Every row names evidence (`test` or `look`) and a slice in §8; a row with neither, or a slice not in §8, is refused. A spec line with no case is listed on a `None found:` line instead (L7). | Test through `edgeCaseGaps`: 4 fixtures (no evidence, no slice, unknown slice, spec line in no row and not on `None found:`) refused, 1 good plan accepted. |
| 5 | QA runs each row for real and reports it by row: its gate2 comment has one `E<n>` line per row; a QA gate2 missing one is refused (L8). | Test through `qaRowGaps`: a comment missing E2 of 3 → refused naming E2; a plan with no table → no check. |
| 6 | The added words fit the prompt-size pins: no pin raised. | `node --test scripts/test/measure-prompt.test.mjs` green; before/after per changed agent in §3 (before: architect 11246.25, pilot 7721.5, QA 5619.25 of 5620.5). |
| 7 | The search has a more-than-one-at-once category, with the status line as its worked case and the question that would have caught it. | Read: the skill's worked case quotes "where does it source the values from when multiple session are open? multiple decks?" and lists 3 rows from status-line-truth §2.1. |
| 8 | A ticket post carries no size: the deck refuses `sliceCount` on a ticket, and ticket-making's proposal has no Estimate (*assumed A5*). | Test: an unsized ticket accepted (before: refused, `deck/test/estimate.test.mjs:340`); a sized one refused with "the architect sizes a ticket". |
| 9 | Nothing the architect reads before Gate 1 carries a pilot size: `pilot tickets`, the merge reply, the planning brief. | Test: 0 counts in `pilot tickets` output for an unsigned ticket (before: "(4 slices)"), 0 in the merge reply (before: "10 slices"). |
| 10 | The Tickets tab shows an unsigned ticket as "sized at Gate 1" and the signed plan's count after, on web and Rune. | View test through `ticketRows`; live look on 2 decks (web, Rune) (before: blank on both). |
| 11 | A ticket is called trivial only after the architect has read the code and reported the lines and files it takes (*assumed A6*). | Read: `agents/pilot.md` names who reads first; the planning skill works issue #274 (39 lines, 21 files, 1 replace) to "trivial". |
| 12 | ticket-making asks the pilot for no number; its Estimates section is the architect's estimate for a run split. | Read: 0 sentences in the skill asking the pilot for a slice count. |
| 13 | *found* check-slices stops reading spec lines at the edge-case heading, so a §2.1 row needs no bar of its own. | Test: a plan with 3 §2.1 rows holding no numeral gets 0 `spec-bar` problems (before: 3, one per row, `scripts/check-slices.mjs:223`). |

### 2.1 Edge cases

| # | Spec | Category | Case | Where it shows | What it says | What they can do next | Slice | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E1 | 2 | empty | A row with an empty "What it says" cell | check-slices output; the deck's gate1 refusal | `E3: "What it says" is empty` | fill the cell, commit, post again | S1, S2 | test |
| E2 | 4 | unsupported input | A row whose evidence is `read` or blank | same | `E3: evidence is test or look` | name a test or a look | S1 | test |
| E3 | 4 | unsupported input | A row naming S9 when §8 has S1-S7 | same | `E3: S9 is not a slice in §8` | name a slice that builds it | S1 | test |
| E4 | 4 | empty | A plan with no §2.1 at all | same | `no ### 2.1 Edge cases table` | add the table, or `None found:` for every line | S1, S2 | test |
| E5 | 2 | unsupported input | The table inside a code fence | same as E4 | as E4: a fenced table is not read | unfence it | S1 | test |
| E6 | 4 | repeated | Two rows with the same E id | same | `E2 is given twice` | renumber | S1 | test |
| E7 | 5 | failure halfway | QA's gate2 comment leaves out E2 | QA's deck_post refusal | `the comment has no line for E2 of the plan's edge cases` | run E2, add its line, post again | S3 | test |
| E8 | 5 | old data | A gate2 on a plan signed before this change (no table) | nothing: the gate2 posts | – no refusal | carry on as today | S3 | test |
| E9 | 2 | old data | A re-cut gate1 of a plan with no table | the gate1 refusal | as E4 | add the table (L9) | S2 | test |
| E10 | 5 | more than one at once | A gate2 posted by the pilot, not QA, with no comment | nothing: only QA's gate2 is checked | – | carry on as today | S3 | test |
| E11 | 2 | more than one at once | The deck daemon still runs the old plugin after an update | check-slices still refuses at the architect | as E1 | `pilot update` restarts the deck | S1 | look |
| E12 | 8 | old data | A ticket stored with a size before this change | the Tickets tab | "sized at Gate 1" (the old number not drawn) | nothing to do | S6 | test |
| E13 | 8 | unsupported input | An analyst posts a ticket with `sliceCount` | the analyst's deck_post refusal | `a ticket carries no size: the architect sizes it at Gate 1` | post again without it | S5 | test |
| E14 | 9 | more than one at once | Two tickets merged, one sized from the old store | the merge reply | `Merged X into Y.` with no count | nothing | S5 | test |
| E15 | 10 | at the limit | A signed plan of 1 slice | the Tickets tab | "1 slice" | nothing | S6 | test |
| E16 | 6 | at and past a limit | An added sentence puts the architect 1 token over its pin | `measure-prompt.test.mjs` fails in the slice gate | `pilot-architect's own share is N tokens, over its 11246.25` | cut words to fit; no pin raise | S4, S7 | test |

None found: 1, 3, 7, 11, 12, 13, prose or a read with no input of their own; categories tried: empty, repeated, more than one at once.

## 3. Findings

- `agents/pilot-architect.md` (320 lines): design tree :107-113; artefact sections :226-267; Report :298. Preloads vertical-slicing and codebase-design (:8).
- `deck/lineage.mjs:90-123` `assertVerdicts` already reads the artefact with git at the gate1's sha (ADR 0142) and refuses on its content; the edge check joins that read. Called once, `deck/server-tools.mjs:361`.
- `deck/server-tools.mjs` is 797 lines, `deck/store-items.mjs` 792, against the 800 bar (`scripts/test/line-bar.test.mjs:16`): neither gains a line.
- `deck/store-items.mjs:174` builds a gate2's evidence gaps on one line; `deck/gate2-evidence.mjs:129-131` `gate2EvidenceGaps(ticket, item, changedNames)` takes git as a function. `deck/gate2-base.mjs:19` `checkGit(repo)` is the sync git it uses.
- `scripts/feature-pr.mjs:70-85` `specOf` copies `## 2` to the next `## ` into the PR the gate1 opens; status-line-truth's PR shows its `### 2.1` (probe: `gh pr list --search status-line-truth --json body`, line 28).
- `scripts/check-slices.mjs:223-247` `specLines` reads every §2 table row; :254 `checkSpec`. Probe: `node scripts/check-slices.mjs <status-line-truth architecture.md>` → 0 problems, its rows happen to hold numerals.
- QA's checks table: `agents/pilot-qa.md:147-148` (spec line | result | evidence), passed as `comment`; `refuseComment` (`deck/server-tools.mjs:251-257`) keeps comments QA's.
- Sizes (`node scripts/measure-prompt.mjs`, own share/pin): pilot 7721.5/7721.5, architect 11246.25/11246.25, QA 5619.25/5620.5. After S4: architect 11246.25, QA 5619.75, pilot unchanged. After S7: architect 11243.25, pilot 7721.5, pins unchanged.
- Ticket size: required at `deck/items.mjs:263`; summed on merge `deck/store-tickets.mjs:304-305`; printed `deck/tickets.mjs:113`, `deck/server-tools.mjs:627`; drawn `deck/view/tickets.mjs:58`, `deck/ui/render-rail.mjs:105-107`, `deck/rune/src/regions/tickets.rs:433`. Decides nothing: `isShortPath` (`deck/items.mjs:564`) reads the plan's count. Posted by `agents/pilot-auditor.md:170`, `agents/pilot-problem-analyst.md:121`, `agents/pilot-opportunity-analyst.md:131`, `skills/ticket-making/SKILL.md:59-67,99,148`. 27 JS and 8 Rune test files post a sized ticket; `deck/testUtils.mjs:166,220` are the shared ones.
- **unconfirmed**: whether `postStored` fixtures pass the post validation (S5's behaviour 1 confirms); which of the 8 gate1 test files reach `assertVerdicts` through git (S2's behaviour 4 confirms).

**Seams**

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| `scripts/edge-cases.mjs` (new) | `edgeCaseRows(md)`, `edgeCaseGaps(md)`, `edgeCaseIds(md)` | the row grammar, today nowhere | in-process |
| `scripts/check-slices.mjs` | `checkSpec(md)` | edge gaps as rule `edge-case` | in-process |
| `deck/lineage.mjs` | `assertVerdicts(repo, post, opts)` | the gate1 artefact read, now edge gaps too | local-substitutable (git) |
| `deck/gate2-evidence.mjs` | `qaRowGaps(ticket, item, readPlan)` | E ids against QA's comment | local-substitutable (git as a function) |
| `deck/items.mjs` | the ticket's field table | a size refused | in-process |
| `deck/tickets.mjs`, `deck/view/tickets.mjs` | `ticketsText`, `ticketRows` | size shown from the plan only | in-process |

Deletion test: `edge-cases.mjs` deleted, the grammar reappears in check-slices and two deck checks, so it stays.

## 4. Ubiquitous language

- **Edge case**: a way a spec line meets an input or state at its edge; one §2.1 row, `E<n>`.
- **Feedback**: the three cells of a row: where it shows, what it says, what they can do next.
- **None found line**: `None found:` under §2.1 naming the spec lines with no case and the categories tried.
- **Unsized ticket**: a ticket before Gate 1; its size is the signed plan's.

## 5. Locked decisions

- **L1** Grilling level Functionality (the user, itm_a14bd86eaa65).
- **L2** Merged itm_3e6990337321 (the user, itm_ba745633bf6b): same file, the architect's directive, and the same prompt pin.
- **L3** The table lives in the artefact as `### 2.1 Edge cases` inside §2, so the PR the gate1 opens carries it with no new code. Rejected: a copy in the gate1 body, which drifts.
- **L4** One parser, `scripts/edge-cases.mjs`, read by check-slices and the deck, as `scripts/verdicts.mjs` is today. Rejected: a regex per caller.
- **L5** The categories and the worked case live in `skills/edge-cases/SKILL.md`, read by path; the directives gain a pointer only, offset by cuts. Rejected: a pin raise (spec 6).
- **L6** Nothing is built on the short path; itm_820462de450e removes it.
- **L7** A spec line with no case goes on a `None found:` line (the user, itm_546d2e42f763). Rejected: a row per line, which pads.
- **L8** QA's gate2 is refused on a missing E id (the user, itm_97b9c1af5e99). Rejected: directive text only.
- **L9** A re-cut of a table-less plan must add the table (the user, itm_bf775f8c201d). Rejected: exempt re-cuts.
- **L10** QA runs on a scratch deck on the feature branch with fixture plans, plus one real plan read (the user, itm_e7ba385380a1).

## 6. Assumed decisions

- **A1** Eighth category, old data or an older version. Default: in. Trades: one more category per line. Rejected: seven. Level: functionality.
  Verdict: stands — assumed: Add it, itm_958c0b65b8f5 open
- **A2** "The user" is whoever meets the case, the agent on an agent-facing surface. Default: so. Rejected: human only, which empties most rows here. Level: functionality.
  Verdict: stands — assumed: Whoever meets it, itm_f51ce13739bb open
- **A5** A sized ticket is refused. Default: refuse (itm_4aa571aa8467). Trades: no size on queued tickets; about 35 test files change. Rejected: accept and hide. Level: functionality.
  Answer: the user chose "Refuse a size" (itm_4aa571aa8467), the default.
  Verdict: stands — pressed by the user on itm_4aa571aa8467
- **A6** The architect reads before trivial is called and reports `trivial: yes|no` with lines and files. Default: so (itm_6636a4fddb95). Trades: an architect start per ticket. Rejected: an explorer read. Level: functionality.
  Answer: the user chose "The architect" (itm_6636a4fddb95), the default.
  Verdict: stands — pressed by the user on itm_6636a4fddb95
- **A9** The deck check and check-slices share one parser. Default: so. Level: technical.
  Verdict: stands
- red team: S2 and S3 both reached for `deck/server-tools.mjs` (797 lines); moved into `lineage.mjs` and `store-items.mjs:174`'s existing line. S5's test sweep and S6's Rune test both own `deck/rune/tests/deck/tickets.rs`: S6 after S5. S4's skill quotes S1's row grammar: S4 after S1. S7 edits the architect's Report, S4 its artefact section: S7 after S4. S2's refusal turns away every gate1 test fixture with no table (`deck/test/gate1-verdicts`, `gate1-lineage`, `gate1-tested`, `landing-recut`, `plan-drift`, `replan`, `lineage-base`, `verdict-record`); S2 owns a shared fixture plan and those files, and S5's sweep edits the same files, so S2 comes after S5.

## 7. Out of scope

The status line's own fix (status-line-truth); the short path; edge cases in the pilot's grilling questions; sizing in the deck's lanes or budget (nothing reads a ticket's size).

## 8. Slices

Width 4; longest stem 3

| Slice | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- |
| S1 check-slices names a gap in an edge-case row | 2, 4, 13 | `scripts/edge-cases.mjs`, `scripts/check-slices.mjs`, `scripts/test/edge-cases.test.mjs`, `scripts/test/check-slices.test.mjs` | – | typescript | [S1](slices/S1.md) |
| S2 The deck refuses a gate1 with an edge-case gap | 2, 4 | `deck/lineage.mjs`, `deck/test/gate1-edge-cases.test.mjs`, `deck/test/lib/plan-fixture.mjs`, the gate1 tests that commit an artefact | S1 (`edgeCaseGaps`), S5 (the gate1 test files) | typescript | [S2](slices/S2.md) |
| S3 The deck refuses QA's gate2 missing a row | 5 | `deck/gate2-evidence.mjs`, `deck/store-items.mjs`, `deck/test/gate2-edge-rows.test.mjs` | S1 (`edgeCaseIds`) | typescript | [S3](slices/S3.md) |
| S4 The architect and QA are told to search and report | 1, 3, 6, 7 | `skills/edge-cases/SKILL.md`, `agents/pilot-architect.md`, `agents/pilot-qa.md`, `scripts/test/edge-cases-prose.test.mjs` | S1 (the row grammar) | typescript | [S4](slices/S4.md) |
| S5 A ticket carries no size | 8, 9 | `deck/items.mjs`, `deck/tickets.mjs`, `deck/store-tickets.mjs`, `deck/server-tools.mjs`, `deck/tools.mjs`, `deck/testUtils.mjs`, `deck/test/estimate.test.mjs`, the sized-ticket test files | – | typescript, rust | [S5](slices/S5.md) |
| S6 The Tickets tab reads "sized at Gate 1" | 10 | `deck/view/tickets.mjs`, `deck/ui/render-rail.mjs`, `deck/rune/src/regions/tickets.rs`, `deck/test/tickets-size-view.test.mjs` | S5 (`deck/rune/tests/deck/tickets.rs`) | typescript, rust | [S6](slices/S6.md) |
| S7 The pilot supplies no size, and trivial waits for a read | 8, 9, 11, 12 | `skills/ticket-making/SKILL.md`, `skills/pilot-planning/SKILL.md`, `agents/pilot.md`, `agents/pilot-architect.md` (Report), the three analysts' definitions, `scripts/test/ticket-size-prose.test.mjs` | S4 (`agents/pilot-architect.md`) | typescript | [S7](slices/S7.md) |

Walking skeleton: S1, one parser and one check run on a real plan.

## 9. Acceptance evidence

1. An architect on the changed plugin writes a plan with a §2.1 table; check-slices passes it and names a row with an empty cell (S1, S4).
2. Its gate1 is refused for a gap, then accepted; the feature PR shows the table (S2, spec 3).
3. A queued ticket reads "sized at Gate 1" on both decks; `pilot tickets` prints no count (S5, S6).
4. QA's gate2 is refused for a missing E line, then accepted with one line per row (S3).
5. `measure-prompt.test.mjs` green with no pin moved (S4, S7).

## 10. Status table

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 2, 4, 13 |
| S2 | planned | – | – | – | S1, S5 | 2, 4 |
| S3 | planned | – | – | – | S1 | 5 |
| S4 | planned | – | – | – | S1 | 1, 3, 6, 7 |
| S5 | planned | – | – | – | – | 8, 9 |
| S6 | planned | – | – | – | S5 | 10 |
| S7 | planned | – | – | – | S4 | 8, 9, 11, 12 |
| feature | planned | feat/edge-cases-in-plans | – | – | S1-S7 | 1-13 |
