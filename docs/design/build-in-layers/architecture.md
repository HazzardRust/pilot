# build-in-layers: one agent builds the whole piece, and a split says why

> Draft, 2026-12-24. Sections 1 to 6 are written; the slice files, §2.1 rows, the red team and §9 are not. See `notes.md`.

## Overview

- **What changes**: A plan is normally built whole by one agent. It is split only for a stated reason.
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
| 5 | A layer gets every check a feature gets today: evidence per behaviour, a reviewer who did not build it, and QA | One small real ticket from the queue, built through the crew on its own branch (L8): 1 evidence row per behaviour, 1 fresh review, 1 QA pass |
| 6 | The builder shows the first behaviour working on real data before building the rest. practitioner: a senior engineer proves the riskiest connection first | Same run: 1 commit holding the first behaviour, dated before the later ones |
| 7 | A layer that outgrows its agent is finished by a fresh agent on the same branch, not cut up | A handed-over layer ends as 1 branch and 1 integrated commit |
| 8 | The closing report of each of the first 5 layer-built features shows time, usage and faults found beside past features of similar size, and how many it compares with. The user decides on slices from it | A report with the 3 figures and the count; a missing figure reads "not recorded", never 0 |
| 9 | Plans signed before this lands are built as signed | Test: 1 old slice plan still passes the checks |

### 2.1 Edge cases

Not written yet. Cases found so far are in `notes.md`.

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
- **File room**: `deck/items.mjs` 799 and `deck/store-items.mjs` 798 of 800 lines, so both are edited in place. Prompt headroom: architect 42, pilot 49.25 tokens (`node scripts/measure-prompt.mjs`).
- **Pictures already fit.** Picture first's S5 allows one `Picture:` line per changed screen, so a layer may name several. Only the 60-line cap is tight.

**Unconfirmed**: whether 800 lines is the right limit, since only 10 past slices were that large (S2's report shows the figures); whether one agent is cheaper on a large layer, where each call re-reads a fuller context (line 8).

**Seams**

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Plan size | `expectedSize(text)` in `scripts/plan-size.mjs` | The `Expected size:` grammar, read by Gate 1, the slice check and the comparison | In-process |
| Path choice | `isShortPath(ticket)` in `deck/items.mjs` | Lines when the plan has them, slice count for older plans | In-process |
| Plan check | `checkSpec(markdown)` in `scripts/check-slices.mjs` | Split reasons, shared part, join, shared files | In-process |
| Comparison | `pilot analytics <slug> --compare` | Size, time, usage and faults of this run and of similar past ones | Local-substitutable: folders and git are given |

## 4. Ubiquitous language

- **Layer**: a whole piece of work built by one agent on one branch.
- **Part**: one `S<n>` row of a plan, a layer or a slice. Whether the deck shows a word for it is open (A2).
- **Split reason**: why a part is separate: `too big`, `independent` or `risky first`. `shared part` and `join` name the two parts a split brings with it.
- **Expected size**: the changed lines the architect expects, without `docs/design`.

## 5. Locked decisions

- **L1** Grilling level: Functionality. The user, itm_8e3785c4bf47.
- **L2** A screen and the API behind it are one layer when they fit. The pilot, from the ticket: a split needs one of its three reasons, and these two must agree. Rejected: two layers by default.
- **L3** A GUI of several pages is one layer until it is too big. The ticket: "a GUI would always be a layer", and two pages is its example of splitting one that "grow[s] too large". Rejected: one agent per screen.
- **L4** Every part keeps its `S<n>` id, so integrate, the run record, the graph and the trailers do not change. The pilot. Rejected: a second id, which every parser would need.
- **L5** Existing slice rules are reworded or deleted; no parallel set for layers. The pilot.
- **L6** "Too big" is marked as a guess in the rule itself, and line 8's report shows what would correct it. The pilot.
- **L7** Planned and signed now, built after Picture first has landed or its trial has failed. The pilot. Rejected: Gate 1 waiting for it, which holds planning for days.
- **L8** QA runs against a real ticket from the queue, on the user's own deck. The user pressed "A real ticket" twice, itm_71f7594f3454; "own deck" is the pilot's reading of it, and the Gate 1 body says so.
  overridden: QA runs before the rules are signed, so that ticket is built by rules that may still change and may need rebuilding, and this feature cannot finish until it is built.
- **L9** Faults found are review, QA and user finds that were fixed. The pilot.

## 6. Assumed decisions

- **A1** A plan skips QA only when it expects at most 300 changed lines; a plan with no size keeps the old count rule.
Tradeoff: work that grows past its estimate still skips QA. Rejected: keep 1 or 2 parts; never skip.
Level: functionality. Question: itm_cbeab374b888

- **A2** The deck keeps the word "slices" until the user has decided on them.
Tradeoff: one layer reads "1 slice" until then. Rejected: say layers now.
Level: functionality. Question: itm_ee4f2e7bbd3a; the user replied "bro we have layers and slices as 2 different things no?", which is not settled.

- **A3** Merge none.
Tradeoff: whichever of this and itm_87c9c9ac87af lands second takes in the other's wording. Rejected: merging it, which waits on a 10-slice ticket.
Level: functionality. Question: itm_eb926009937b

- **A4** Too big is about 800 changed lines, a guess: builders of 600 to 900 lines peaked near 220,000 tokens, and the warning comes at 225,000.
Tradeoff: 57 of 108 past features would have fitted one layer. A higher limit relies more on line 7's hand-over.
Level: technical.

- **A5** The size is a body line, `Expected size: <n> changed lines`, on the Gate 1 and above the §8 table, not a new `deck_post` field.
Tradeoff: a line can be mistyped, so a Gate 1 without a readable one is refused. Rejected: a field, whose schema every pilot and architect call would carry.
Level: technical.

- **A6** A part's file may hold 120 lines instead of 60.
Tradeoff: a longer read for each reader. Rejected: 60, which a whole GUI's behaviours and pictures do not fit.
Level: technical.

- **A7** Usage and time come from `pilot analytics <slug> --compare`, run by the pilot for its `Findings:` reply.
Tradeoff: a few minutes at the end of a run. Rejected: the deck reading transcripts, which would block it.
Level: technical.

- **A8** For L8, the real ticket's session loads the new rules from this feature's worktree with `claude --plugin-dir <worktree>`, and the user's deck is started from that worktree with `pilot deck --from <worktree>`. The installed plugin is not swapped. The deck is shared, so every session on this computer uses the unlanded deck until it is put back.
Tradeoff: a fault in the new deck code reaches all of the user's work while QA runs. Rejected: leaving the installed deck running, which would count one layer as a short path and skip the QA that line 5 must show; swapping the installed plugin, which would also change the rules of every session.
Level: functionality. Question: not posted yet.

### How QA runs the real ticket (L8, A8)

1. When QA starts, pick the smallest queued ticket that expects more than 300 changed lines, so it gets QA, and that touches none of this feature's files. The pilot names it to the user before it starts.
2. It has its own Gate 1, branch, QA and Gate 2. Nothing of it lands with this feature, and this feature's Sign off does not land it.
3. If QA fails: start the installed deck again, end the session that loaded the worktree, and keep the ticket's branch unlanded. Its plan is re-cut under whichever rules stand.

**Unconfirmed**, for QA to prove on a scratch deck first: that the installed deck reads a ticket the new deck wrote; the exact command that puts the installed deck back; that `--plugin-dir` overrides the installed copy without loading both (ADR 0170 saw both load at reach `everything`); and which copy of `rules/vertical-execution.md` that session reads.

## 7. Out of scope

- Deciding whether slices go: line 8 gives the user the figures.
- Renaming the `vertical-slicing` skill, `check-slices` or the `S<n>` id.
- Why Rune's features were lost: itm_a668e35995a5.
- Changing the rule that an added part or a fix is its own `S<n>`.

## 8. Slices (draft cut, not checked)

Width 2; longest stem 2. About 900 changed lines in all, under the pilot's 1,500. Three parts, so the installed deck still sends this ticket through QA.

| Slice | Title | Spec | Files owned | After |
| --- | --- | --- | --- | --- |
| S1 | A plan's size decides whether it skips QA | 5, 9 | `scripts/plan-size.mjs` (new), `deck/items.mjs`, `deck/store-items.mjs`, `deck/gate2-evidence.mjs`, `deck/README.md`, tests | – |
| S2 | The closing report compares a layer-built feature with past ones | 8 | `deck/analytics.mjs`, `deck/transcripts.mjs`, `bin/pilot.mjs`, tests | S1 (`expectedSize`) |
| S3 | Plans are layers, and the crew builds them whole | 1, 2, 3, 4, 5, 6, 7, 9 | `skills/vertical-slicing/SKILL.md`, `scripts/check-slices.mjs`, `agents/pilot-architect.md`, `agents/pilot-implementer.md`, `agents/pilot-co-pilot.md`, `agents/pilot.md`, `skills/pilot-slices/SKILL.md`, `skills/pilot-concluding/SKILL.md`, `skills/ticket-making/SKILL.md`, `rules/vertical-execution.md`, `hooks/context-size-guard.js`, `README.md`, `GLOSSARY.md`, tests | S1 (`expectedSize`) |

**Built after Picture first** (itm_54f03933ff50, planned at 9620c460), whether it lands or its trial fails. If it lands, merge the base and replan. Files both edit:

| File | Picture first | Here |
| --- | --- | --- |
| `scripts/check-slices.mjs`, `skills/vertical-slicing/SKILL.md` | S5, S8 | S3 |
| `agents/pilot-architect.md`, `agents/pilot-implementer.md` | S6 | S3 |
| `agents/pilot-co-pilot.md`, `agents/pilot.md`, `GLOSSARY.md` | S9 | S3 |
| `deck/gate2-evidence.mjs`, `deck/store-items.mjs` | S4, S7 | S1 |
| `bin/pilot.mjs`, `deck/README.md` | S2, S3 | S1, S2 |
