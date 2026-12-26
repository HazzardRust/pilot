# build-in-layers: one agent builds the whole piece, and a split says why

## Overview

- **What changes**: A plan is normally built whole by one agent. It is split only for a stated reason, and the deck says how many layers and slices it has.
- **Why**: Thin pieces, one agent each, cost more time and usage without a shown gain in quality.
- **What you'll notice**: Fewer parts in each plan, and a closing report that compares time, usage and faults with past features.
- **Can it be undone**: Yes, a two-way door: a revert restores the old planning rules. Plans signed before it are built as they were signed.

## 1. Problem

The user: "slices were built around older, dumber models [...] now it is holding them back more than it is helping". They want a layer, "covered in one fell swoop with a single agent", with splitting as the exception.

The test on itm_c73dbd700294: one screen, one build each way. The user saw no real difference, 47 of 47 checked functions worked in both, and six agents wrote 2.3 times the tokens. It shows a cost difference and proves nothing on quality.

## 2. Spec

Accepted by the pilot as the working spec, 2026-12-24.

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | A plan is one layer unless a line 2 reason applies: one agent builds the whole piece, for any kind of work | The changed architect plans a sample one-page GUI request and a sample API request: 1 build row each |
| 2 | Every extra layer states why it is separate: too big for one agent, parts that need not agree, or a risky part proven first | Test: a split with no reason is refused. A sample two-page plan gives 1 reason per split |
| 3 | When split layers must agree, one agent first builds what they share, and the others start from it | A sample two-page plan: the shared part blocks both pages |
| 4 | Two independent layers can be built at once and joined later. The plan says where they meet before either starts. They share 0 files; the join may change both | Test: side-by-side layers naming one file are refused. A sample plan shows both layers, then the join |
| 5 | A layer gets every check a feature gets today: evidence per behaviour, a reviewer who did not build it, and QA | The first ticket after landing, L8 being dropped (itm_c64e83d2e51b), so not yet shown: 1 evidence row per behaviour, 1 fresh review, 1 QA pass |
| 6 | The builder shows the first behaviour working on real data before building the rest. practitioner: a senior engineer proves the riskiest connection first | A sample layer's branch (S3's behaviour 7), and the first ticket after landing, not yet shown: 1 commit holding the first behaviour, dated before the later ones |
| 7 | A layer that outgrows its agent is finished by a fresh agent on the same branch, not cut up | A handed-over layer ends as 1 branch and 1 integrated commit |
| 8 | The closing report of each of the first 5 layer-built features shows time, usage and faults found beside past features of similar size, and how many it compares with. The user decides on slices from it | A report with the 3 figures and the count; a missing figure reads "not recorded", never 0 |
| 9 | Plans signed before this lands are built as signed | Test: 1 old slice plan still passes the checks |
| 10 | The deck names each part for what it is, on the web deck, in Rune and in the closing report; plans already signed keep "slices". From the user's yes (L10) | Test: one plan reads "1 layer" and an old one "3 slices" in all 3 places |

### 2.1 Edge cases

| # | Spec | Category | Where it shows | What it says | What they can do next | Slice | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- |
| E1 | 5, 10 | empty | The refused Gate 1 post | That the size line is missing, with its exact form | Add the line and post again | S1 | test |
| E2 | 5, 10 | unsupported input | The refused Gate 1 post | That a size of 0, a word or no layer is not readable | Correct the line | S1 | test |
| E3 | 10 | unsupported input | The refused Gate 1 post | Both counts, when layers and slices do not add up to the plan's parts | Correct either count | S1 | test |
| E4 | 5 | at and past a limit | The ticket's row | "short path" at 300 changed lines, nothing at 301 | Nothing; at 301 QA runs | S1 | test |
| E5 | 5, 9, 10 | old data or an older version | The ticket's row | "2 slices" and "short path", as today | Nothing | S1 | test |
| E6 | 10 | repeated | The closing report | "Built in 1 layer, 2 slices" when 2 fixes were added | Nothing | S1 | test |
| E7 | 1, 2 | empty | The plan check, exit 1 | The part that gives no reason, and the 5 allowed ones | Give a reason or join the parts | S3 | test |
| E8 | 3 | failure halfway | The plan check, exit 1 | The shared part that nothing waits for | Name it as the blocker, or drop it | S3 | test |
| E9 | 4 | more than one at once | The plan check, exit 1 | The two parts and the file or folder both name | Move the file, or put one after the other | S3 | test |
| E10 | 7 | interrupted mid-action | The run's friction list | Each hand-over, a second one too | Nothing; the next agent carries on, same branch | S3 | look |
| E11 | 8 | empty | The comparison | "not recorded" for each figure without data | Nothing | S2 | test |
| E12 | 8 | empty | The comparison | "0 past features of similar size" | Read this run's figures alone | S2 | test |
| E13 | 8 | at and past a limit | The comparison | "layer-built feature 5 of 5"; none from the sixth on | Answer whether slices go | S2 | test |
| E14 | 2, 9 | old data or an older version | The refused Gate 1 post | An old plan cut again needs the size line, then the reasons | Add both | S3 | test |

None found: 6; it is one order of work inside a build, with no input of its own.

## 3. Findings

Read at f1eaf935. Measured 2026-12-24 on this machine, read only.

| Fact | Figure | Source |
| --- | --- | --- |
| Size of a slice | median 144 changed lines, p90 408 (737 commits) | `git log --since=45 days --no-merges --shortstat`, subjects `feat(<slug>): S<n>` |
| Size of a feature with 2 or more slices | median 693, p75 1,442 (108 features) | the same with `--numstat`, without `docs/design`, `vendor/` and `package-lock` |
| A builder's context | starts near 40,000 tokens, median peak 127,000; 69 of 1,002 passed 225,000 | `~/.claude/pilot/calls/*.jsonl`, `agentType` implementer |
| Median peak by lines changed | 100-200: 125,000 (129 slices); 300-400: 156,000 (37); 400-600: 186,000 (33); 600-900: 220,000 (9) | calls log joined to commits by the brief's `feat(<slug>): S<n>` |
| What the short path saves, median per agent | QA 29 min and 41,000 output tokens; co-pilot 44,000; fundamentalist 20,000; evidence runner 15,000; bug finder 9,000 | calls log |
| Would skip QA at 300 lines | 14 of 108, or 31 of 127 with one-slice features; today 21 and 40 | the size query |
| Records with both gate times | 14 of 230 | `docs/design/*/run.json` |

- **One layer would skip QA today.** `isShortPath` (`deck/items.mjs`) reads `plan.sliceCount <= 2` (ADR 0168).
- **Nothing compares files across a plan.** `checkSlice` (`scripts/check-slices.mjs`) reads one file at a time; `checkSpec` reads §2, §6 and §8 for markers only.
- **The deck must not read usage itself.** `readRun` (`deck/transcripts.mjs`) took 8 to 25 s a run on 5 runs. The report's `Findings:` reply already takes text from the pilot.
- **An unknown plan field survives the older deck.** It reads `ticket.plan` by field name and copies the rest along (`deck/store-tickets.mjs:555`, `deck/store-runs.mjs:736`); the store stays version 4.
- **The word "slices" is drawn in 6 places**: `deck/ui/render-rail.mjs:110`, `deck/tickets.mjs:113`, `deck/closing-report.mjs:180`, `deck/archive-detail.mjs:23`, `deck/archive-kinds/runs.mjs:28`, `deck/rune/src/regions/tickets.rs:437`. The Status table's head says it in `deck/ui/render-strip.mjs:76` and `deck/rune/src/regions/status.rs`.
- **Past figures are thin.** Of 230 records, 14 hold both gate times, 8 hold review rows and 170 hold fixed findings. 168 commits of the last 45 days carry `Review:` rows, so faults are read from both.
- **File room**: `deck/items.mjs` 799 and `deck/store-items.mjs` 798 of 800 lines, so both are edited in place. Prompt headroom: architect 42, pilot 49.25 tokens (`node scripts/measure-prompt.mjs`).
- **Pictures already fit.** Picture first's S5 allows one `Picture:` line per changed screen, so a layer may name several. Only the 60-line cap is tight.

**Unconfirmed**: whether 800 lines is the right limit, since only 10 past slices were that large (S2's report shows the figures); whether one agent is cheaper on a large layer, where each call re-reads a fuller context (line 8).

**Seams**

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Plan size | `expectedSize(text)`, `partsWords(parts)` in `scripts/plan-size.mjs` | The size line's grammar and the words for parts, used by Gate 1, the plan check, the comparison and 6 drawn places | In-process |
| Path choice | `isShortPath(ticket)` in `deck/items.mjs` | Lines when the plan has them, part count for older plans | In-process |
| Plan check | `checkSpec(markdown)` in `scripts/check-slices.mjs` | Split reasons, shared part, join, shared files | In-process |
| Comparison | `compareRun(slug, sources)` in `deck/run-compare.mjs` | Size, time, usage and faults of this run and of similar past ones | Local-substitutable: folders and git are given |

## 4. Ubiquitous language

- **Layer**: a whole piece of work built by one agent on one branch.
- **Slice**: a small part that serves layers: what they share, a risky part proven first, their join, or a fix added later (A9).
- **Part**: one `S<n>` row of a plan, a layer or a slice.
- **Split reason**: why a part is separate. `too big` and `independent` make a layer; `risky first`, `shared part` and `join` make a slice.
- **Expected size**: the changed lines the architect expects, without `docs/design`, and the layers and slices they come in.

## 5. Locked decisions

- **L1** Grilling level: Functionality. The user, itm_8e3785c4bf47.
- **L2** A screen and the API behind it are one layer when they fit. The pilot, from the ticket: a split needs one of its three reasons, and these two must agree. Rejected: two layers by default.
- **L3** A GUI of several pages is one layer until it is too big. The ticket: "a GUI would always be a layer", and two pages is its example of splitting one that "grow[s] too large". Rejected: one agent per screen.
- **L4** Every part keeps its `S<n>` id, so integrate, the run record, the graph and the trailers do not change. The pilot. Rejected: a second id, which every parser would need.
- **L5** Existing slice rules are reworded or deleted; no parallel set for layers. The pilot.
- **L6** "Too big" is marked as a guess in the rule itself, and line 8's report shows what would correct it. The pilot.
- **L7** Planned and signed now, built after Picture first has landed or its trial has failed. The pilot. Rejected: Gate 1 waiting for it, which holds planning for days.
- **L8** QA runs against a real ticket from the queue, on the user's own deck, which runs this feature's unlanded code meanwhile. The user, itm_71f7594f3454 and itm_4d15ea15c1a0 (was A8). Steps below §6. Rejected: a separate test deck, the default.
  overturned: the user dropped it on 2026-12-26 (itm_c64e83d2e51b). No real ticket is built on their deck for this feature, and QA stays on its scratch deck and scratch clone. What only that ticket would have shown is shown by the first ticket after landing, and Gate 2 lists it as not yet shown.
  overridden (before that): every session on this computer uses the unlanded deck during the test, and the ticket is built by rules not yet signed, so it may need rebuilding.
- **L9** Faults found are review, QA and user finds that were fixed. The pilot.
- **L10** The deck names each part for what it is, "1 layer" or "3 slices", on the web deck, in Rune and in the closing report; plans already signed keep "slices". The user, itm_ee4f2e7bbd3a (was A2). Rejected: "slices" for all until the user decides on them.
- **L11** A plan skips QA only when it expects at most 300 changed lines; one with no size keeps the old count rule. The user, itm_cbeab374b888 (was A1). Trades away: work that grows past its estimate still skips QA. Rejected: keep 1 or 2 parts; never skip.
  overtaken: ADR 0301 (self-right, 0e10e1cd) removed QA skipping, so every ticket gets QA, and E4 and the "short path" in E5 drop with it. Assumed 2026-12-26: itm_c6d4692b10d9 closed on its default with no answer from the user, who can still change it at Gate 2.
- **L12** No other ticket is merged into this one. The user, itm_eb926009937b (was A3). Trades away: whichever of this and itm_87c9c9ac87af lands second takes in the other's wording. Rejected: merging it, which waits on a 10-slice ticket.

## 6. Assumed decisions

A1, A2, A3 and A8 are answered: L11, L10, L12 and L8.

- **A4** Too big is about 800 changed lines, a guess: builders of 600 to 900 lines peaked near 220,000 tokens, and the warning comes at 225,000.
Tradeoff: 57 of 108 past features would have fitted one layer. A higher limit relies more on line 7's hand-over.
Level: technical.
  Verdict: stands

- **A5** The size is a body line, `Expected size: 640 changed lines in 1 layer` (or `in 2 layers and 1 slice`), on the Gate 1 and above the §8 table, not a new `deck_post` field.
Tradeoff: a line can be mistyped, so a Gate 1 without a readable one is refused. Rejected: a field, whose schema every pilot and architect call would carry.
Level: technical.
  Verdict: stands

- **A6** A part's file may hold 120 lines instead of 60.
Tradeoff: a longer read for each reader. Rejected: 60, which a whole GUI's behaviours and pictures do not fit.
Level: technical.
  Verdict: stands

- **A7** Usage and time come from `pilot analytics <slug> --compare`, run by the pilot for its `Findings:` reply.
Tradeoff: a few minutes at the end of a run. Rejected: the deck reading transcripts, which would block it.
Level: technical.
  Verdict: stands

- **A9** Whole pieces are layers; the small parts that serve them are slices: what they share, a risky part proven first, their join, and fixes added later.
Tradeoff: a large join is still called a slice. Rejected: calling every part of a new plan a layer.
Level: functionality. Question: itm_fe2d6efd62a3
  Verdict: stands — the user chose it, itm_fe2d6efd62a3

- red team: a check that wanted reasons from every plan would refuse the old plans line 9 protects. It now applies only to a plan with the size line, which the deck demands of every new Gate 1.
- red team: once the installed deck is back it reads the real ticket's one part as a small plan and would let it skip QA. So the swap back waits until that ticket has landed or is parked.
- red team: during the test, a Gate 1 from any other session is refused until it carries the size line. The refusal gives the exact form, and the message to the user says so.
- red team: S1 and S3 would both have written the rule for which part is a slice. S1 owns the words and counts; S3 only checks the counts against the reasons.
- red team: fixes added after Gate 1 made "Built in 1 layer" false. The report counts the record's rows, less the plan's layers, as slices (E6).

### How the real ticket runs (L8)

**Dropped by the user on 2026-12-26 (itm_c64e83d2e51b). Nobody runs any step below; it is kept as the record of what was signed.**

What the unlanded deck writes that the installed one does not know: `size` and `layers` on a signed ticket's plan. The installed deck ignores both and keeps them; nothing else in the store changes, by reading the code.

**One pilot session at a time.** The deck hands each reply to a repository's pilot once, whichever session asks first (`markDelivered`, `deck/store-runs.mjs`). It holds one implementing ticket per repository, and frees that hold when a pilot session starts there (`releaseCoPilot`). Two sessions would take each other's replies and lanes, so the pilot closes its session and one new session with the new rules runs the ticket. The pilot does these steps, not QA, whose agent ends with that session.

1. QA proves the **Unconfirmed** list on a scratch deck over a copy of the store, finishes every other check, and posts its walkthrough, which frees the implementing lane. A failure stops here.
2. The pilot picks the smallest queued ticket that expects more than 300 changed lines, so it gets QA, and touches none of this feature's files.
3. **The user's go-ahead**, a blocking question with no default. Without a Yes nothing below happens, and this feature waits. That Yes is also the only permission to stop their deck by its pid. It says: which ticket; that it lasts until that ticket has landed or is parked, which may be a day or more; that every session on this computer uses the unfinished deck meanwhile; that other sessions' Gate 1s need the size line; and that replying "give me my deck back" in the chat ends it early.
4. With no agent of this repository's pilot live and no landing running: `pilot store export <file>`, keep a copy of the two files in `<rules dir>/.claude/rules/`, copy the worktree's `rules/orchestration.md` and `rules/vertical-execution.md` over them (every session that reads that folder gets the new rules meanwhile), and `npm ci` in the worktree. Tell the user the deck stops now.
5. Stop the deck by the pid `http://127.0.0.1:4321/api/health` gives, then `pilot deck --from <worktree>`. That is refused if another session brought the installed deck back first: try again, 3 times at most, then leave the installed one up and tell the user.
6. Save this feature's record last with `deck_status`, its `next` naming the real ticket and this section. Do not run `pilot handoff`: it clears the old window, which would carry on under the old rules.
7. The user's steps, given to them with the paths filled in:
   - In the pilot's window, type `/exit`.
   - In a new PowerShell window, one line at a time: `cd C:\Users\jrylk\Projects\pilot`, `$env:CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD='1'`, `claude --plugin-dir <worktree> --add-dir <rules dir> --agent pilot:pilot --settings C:\Users\jrylk\.claude\pilot\start-settings.json`
   - Until step 9, do not press Start for this repository or type `pilot start`: both open a session with the old rules.
8. That session picks the run up from its record and takes the real ticket through its own Gate 1, branch, QA and Gate 2. This feature's Sign off does not land it. The comparison is run as `node <worktree>/bin/pilot.mjs analytics <slug> --compare`, since `pilot` alone is the installed one.
9. **Going back**, once the ticket has landed or is parked, no agent is live and no landing is running: save this feature's record last, stop that deck by its pid, start the installed one with `pilot deck`, put the two kept rules files back, and tell the user it is back. The user then types `/exit` in that window, and `pilot start` in `C:\Users\jrylk\Projects\pilot`. Only then is this feature's Gate 2 posted.

**Ending early**, on the user's word or a failure: live agents finish their step and push, then the real ticket is parked, or released if it is implementing. Its branch stays, unlanded. A blocking question on it, resume or drop, keeps the old rules from picking it up. It is not built further until this feature has landed, because the installed deck would let its one part skip QA. Then step 9. Line 5's evidence is missing in that case, so the pilot asks the user how to finish this feature. The backup is restored only if the installed deck cannot read the store, since that loses what was written after it.

**Unconfirmed**, for step 1: that the installed deck reads a store the new one wrote; that `pilot deck` brings the installed one back; that step 7's command loads the worktree's copy alone, hooks and rules included, though the settings file also turns the installed one on (ADR 0170 saw both load at reach `everything`; this machine is at `rules`); that the new session picks up the record; that a blocking question keeps the parked ticket from being picked up.

## 7. Out of scope

- Deciding whether slices go: line 8 gives the user the figures.
- Renaming the `vertical-slicing` skill, `check-slices` or the `S<n>` id.
- Why Rune's features were lost: itm_a668e35995a5.
- Changing the rule that an added part or a fix is its own `S<n>`.

## 8. Slices

Width 2; longest stem 2. About 1,200 changed lines in all: S1 500, S2 300, S3 400. Three parts, so the installed deck still sends this ticket through QA. S1 is the walking skeleton: one plan's size read from its Gate 1 and shown on the deck.

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | A plan's size decides whether it skips QA, and the deck names its parts | 5, 9, 10 | `scripts/plan-size.mjs` (new), `deck/items.mjs`, `deck/store-items.mjs`, `deck/gate2-evidence.mjs`, `deck/closing-report.mjs`, `deck/tickets.mjs`, `deck/archive-detail.mjs`, `deck/archive-kinds/runs.mjs`, `deck/view/tickets.mjs`, `deck/ui/render-rail.mjs`, `deck/ui/render-parts.mjs`, `deck/ui/render-strip.mjs`, `deck/rune/src/regions/tickets.rs`, `deck/rune/src/regions/status.rs`, `deck/README.md`, tests | – | `pilot:typescript-reviewer`, `pilot:rust-reviewer` | [S1](slices/S1.md) |
| S2 | The closing report compares a layer-built feature with past ones | 8 | `deck/run-compare.mjs` (new), `deck/analytics.mjs`, `scripts/review-stats.mjs`, `bin/pilot.mjs`, `deck/README.md`, tests | S1 (`expectedSize`, `deck/README.md`) | `pilot:typescript-reviewer` | [S2](slices/S2.md) |
| S3 | Plans are layers, and the crew builds them whole | 1, 2, 3, 4, 5, 6, 7, 9 | `scripts/check-slices.mjs`, `skills/vertical-slicing/SKILL.md`, `agents/pilot-architect.md`, `agents/pilot-implementer.md`, `agents/pilot-co-pilot.md`, `agents/pilot.md`, `skills/pilot-planning/SKILL.md`, `skills/pilot-slices/SKILL.md`, `skills/pilot-concluding/SKILL.md`, `skills/ticket-making/SKILL.md`, `rules/vertical-execution.md`, `hooks/context-size-guard.js`, `README.md`, `GLOSSARY.md`, tests | S1 (`expectedSize`) | `pilot:typescript-reviewer` | [S3](slices/S3.md) |

**Built after Picture first** (itm_54f03933ff50, planned at 9620c460), whether it lands or its trial fails. If it lands, merge the base and replan. Files both edit:

| File | Picture first | Here |
| --- | --- | --- |
| `scripts/check-slices.mjs`, `skills/vertical-slicing/SKILL.md` | S5, S8 | S3 |
| `agents/pilot-architect.md`, `agents/pilot-implementer.md` | S6 | S3 |
| `agents/pilot-co-pilot.md`, `agents/pilot.md`, `GLOSSARY.md` | S9 | S3 |
| `deck/gate2-evidence.mjs`, `deck/store-items.mjs` | S4, S7 | S1 |
| `bin/pilot.mjs`, `deck/README.md` | S2, S3 | S1, S2 |

Rune looks and works like the web deck (itm_a3d857cbdd07) also edits `deck/rune/src/regions/tickets.rs` and `status.rs`; whichever lands second takes in the other's few lines.

## 9. Acceptance evidence

In the order a user meets it:

1. A sample one-page GUI request and a sample API request each come back as a plan with 1 part, called 1 layer.
2. A sample two-page plan shows the shared part first, both pages after it with a reason each, and 0 files in common.
3. A plan with a split and no reason, and one whose side-by-side parts name one file, are refused by name.
4. On the deck and in Rune, side by side, a new plan's ticket reads "1 layer" and an old one "3 slices".
5. Not yet shown: the first ticket after landing shows it (L8 dropped, itm_c64e83d2e51b): first behaviour committed on real data before the rest, 1 evidence row per behaviour, 1 fresh review, 1 QA pass.
6. A layer stopped partway is finished by a second agent: 1 branch, 1 integrated commit.
7. Not yet shown: the first ticket after landing shows it: its closing report reads "Built in 1 layer" and shows time, usage and faults beside past features, with how many.
8. Dropped with L8: the user's deck was never swapped.

## 10. Status table

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 5, 9, 10 |
| S2 | planned | – | – | – | S1 | 8 |
| S3 | planned | – | – | – | S1 | 1-7, 9 |
| feature | planned | feat/build-in-layers | – | – | S1-S3 | 1-10 |
