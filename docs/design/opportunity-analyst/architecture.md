# opportunity-analyst: from a confirmed cause to the opportunities it opens

Ticket `itm_68c5ee58f5e2` · base `hazzardrust-pilot` (80bddec5) · ADR NNNN (the landing numbers it) · merge: none (`itm_d5fa6ae57dc9`)

## Overview

- **What changes**: Once a deep problem's cause is proven and its fix is not tiny, a second agent widens it. It designs several fixes, prices going further, finds the same weakness elsewhere and proposes extensions rooted in it, each with a cost.
- **Why**: The deck's slowness sat unfixed for a long time as gains nobody went looking for.
- **What you'll notice**: After a long or large analysis, one proposal on the deck with rows for the fix, the steps beyond it, gains elsewhere and new ideas, each with its size. Nothing becomes a ticket without your yes. A small fix is still proposed straight away.
- **Can it be undone**: Two-way door; it adds an agent and a cited method, and narrows when the existing analysis proposes.

## 1. Problem

The user, on `itm_c502e0626ecf`: "this performance thing was an issue for a while ... in part just a form of latent gains
that just needed looking for. this is where something like opportunity analysis can come in. it should take an existing
problem from the problem analysis ... and it should expand on it - if this problem exists, we can build a solution, but
how much would it cost to go a bit further? ... what opportunities are in front of us, how much do they cost, and do some
real exploring." "it presents the possible ticket proposals to solve, but it also came across some latent gains ... not
on accident, but because this is it's job. in another case it might propose some extensions on existing features. maybe
even new features." "i want opportunity analysis to occur every time problem analysis finishes and the fix isnt
something miniature - anything that wouldnt be more than 3 slices, or if the problem analyser took some time." "follow
the same approach in how the problem analyser was made ... the same Kepner-Tregoe source ... find other sources as well.
in an ideal world this agent would be a nucleus for autonomous pathfinding." "the ticket proposals shouldnt rlly be the
problem analyser's job anymore unless it is something simple and small."

## 2. Spec

*Assumed* as a whole until the user confirms it; the pilot accepted lines 1-10 as the proposed spec.

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | A finished problem analysis with at least one confirmed cause over the small-fix bar *(A1)* goes to `pilot:pilot-opportunity-analyst`. The problem analyst posts no proposal; it returns `case:` with its state thread, logbook path, confirmed causes and the bar's numbers, and the pilot spawns the opportunity analyst with that case. | Roster pins green. A seeded case forced over the bar: 0 proposals by `problem-analyst`, 1 by `opportunity-analyst`. |
| 2 | Under the bar the problem analyst proposes as today and the pilot spawns no opportunity analyst. | Seeded bug (1 slice, minutes): 1 proposal by `problem-analyst`, 0 opportunity analysts spawned. |
| 3 | Per confirmed cause it designs at least 2 candidate solutions that differ in kind, scored on MUSTs and WANTs, each resting on a file:line or a source from an explorer it spawned (practitioner: Ousterhout, design it twice). | Logbook: >= 2 candidates per cause, each with its evidence, and >= 1 explorer spawn logged. |
| 4 | Past the chosen fix it prices a ladder of "a bit further": at least 2 rungs, each its added cost in slices and the gain it buys. | Proposal: >= 2 rows of kind `further`, each with an estimate and a gain. |
| 5 | It looks for the same weakness elsewhere and sizes each instance: a measurement on a copy, or a count of sites, and whether it sits on the system's constraint (practitioner: performance engineer, Gregg and Goldratt). | Seeded sibling in `fixtures/debug-repo`: found as a `latent` row, 1 of 1, with a measured before. |
| 6 | Extensions and new features each name the cause or IS / IS NOT row they are rooted in. | Proposal: 0 `extension` rows without a Rooted-in cell. |
| 7 | It ends in one proposal per case, ticket-making's table plus Kind (`fix`, `further`, `latent`, `extension`) and Rooted-in columns, ranked by value over cost, each row with its after bar, the risk of acting and of not acting. Nothing becomes a ticket without the user's Yes *(A2)*; on Yes it posts and owns the tickets. | Deck test: `ownerOf` and `authorKind` give `opportunity-analyst`. Seeded run: 1 proposal under byline `opportunity-analyst`. |
| 8 | Its method is the `opportunity-analysis` skill beside `problem-analysis`, from Kepner-Tregoe's potential opportunity analysis and at least 2 other sources, every rule cited; the logbook and cleanup rules are `problem-analysis`'s, named, not copied. | 0 uncited rules on a read; every source in §3 with its status, 0 `not found`. |
| 9 | It measures in worktrees and temp dirs it makes and removes them, as the problem analyst does (ADR 0237 L4). | On each seeded run the opening and closing snapshots match; 0 named temp dirs left. |
| 10 | It opens a state thread (a `report` it owns) before any work, replies once per step, and closes it when it ends. | Seeded run: the thread is open throughout and closed after; one reply per method step. |
| 11 | QA tries it on a scratch deck on the seeds and on the real deck-press analysis *(A3)* (practitioner: the user, judging the rows on their own system). | QA's walkthrough: on 1 real case the user marks every row keep or drop, 0 rows unmarked. |

Cannot mean here: tickets posted, or analyses started, by the agent unasked; that is the A2 fork. "Took some time"
is read from the logbook's timestamps, the only clock an analysis keeps.

## 3. Findings

**What exists**
- `agents/pilot-problem-analyst.md` (163 lines): brief, state thread, freedom bounded by cleanup, proposal and tickets on Yes, report forms `analysis:`, `busy:`, `no cause:`, `out of scope:` (:147-152). The live analysis `itm_555378e07468` has finished, so the contract change catches no run mid-way.
- `skills/problem-analysis/SKILL.md` (188 lines): Appraise ... Decide (MUST/WANT over >= 2 fixes, :126), Potential problems (:135), Propose (:143), Logbook (:29), Cleanup (:155), Sources. ADR 0237 L1-L11; its design (`docs/design/debugging-workflow/architecture.md:82`) left KT's potential opportunity analysis out as "not a problem".
- `agents/pilot.md:72` `## A problem goes to the analyst`: routing, the open-analysis check, the brief, closing a state thread left open, offering `no cause:` strategies. Agent list :5, Models table :550. Its own share is pinned at 12470 (`scripts/test/measure-prompt.test.mjs`).
- A crew kind is a list entry in five places: `deck/items.mjs:351` (`AUTHOR_KINDS`), `:374` (`OWNER_KINDS`, which also builds `pilot wait --as` at `deck/wait.mjs:61` and the refusal at `deck/server-tools.mjs:683`), `deck/ui/deck.css:30,518`, `deck/rune/src/theme.rs:70,158` with `deck/rune/theme.json:12`. Pinned by `deck/test/author.test.mjs`, `owner.test.mjs:120`, `wait-as.test.mjs:219`, `hooks/test/owner-hooks.test.js:54`, `deck/rune/tests/deck/theme.rs`. `authorKind` strips `pilot:pilot-` (`deck/items.mjs:363`).
- One analysis per deck is `isAnalysis` (`deck/store-items.mjs:184`): `report` and author `problem-analyst`, so an opportunity analyst's state thread is not counted.
- Roster pins: `scripts/test/pilot-agents.test.mjs:29` (`CREW`) and :235 (the analyst's skill and children), `crew-voice.test.mjs:19`, `cd-shape-wording.test.mjs:14`, `fixtures/init-enabled.json:124`, `README.md:155`, `GLOSSARY.md:14`, `rules/orchestration.md:71` (child budgets).
- `fixtures/debug-repo/`: four seeds in `PLANTED.md`, pinned at 4 by `scripts/test/debug-repo.test.mjs:35`. The slowness is `rows.find` inside a loop in `src/report.js`.
- A proposal is a `question` with `proposal: true`, any author, Yes / Change (`skills/ticket-making/SKILL.md:76`).
- Overlap: `feat/fundamentalist-evidence` (lands first) edits `agents/pilot.md` and `scripts/test/pilot-agents.test.mjs`; S3 and S4 merge after it.

**Sources** (checked 2026-12-02 by an explorer; V page text, S secondary, H headings or citation only)

| Rule it grounds | Source | Status |
| --- | --- | --- |
| Opportunities listed first, a problem can be turned into one; their likely causes; promoting actions | Kepner-Tregoe, "COVID-19 Pandemic: In Search of Silver Linings", kepner-tregoe.com (steps 1-3 of potential opportunity analysis) | V |
| Each opportunity: condition for success, benefit against cost ("now, later, or never"), risk of acting and of not acting, an owner | Kepner-Tregoe, "How Proactive Leadership Drives Customer Value Through Strategic Thinking", kepner-tregoe.com | V |
| MUSTs and WANTs over the candidates | KT decision analysis, as cited by `problem-analysis` | V (ADR 0237) |
| Candidates differ in kind; compare on stated criteria; a hybrid allowed | Ousterhout, *A Philosophy of Software Design*, ch. 11 "Design it Twice", 2018 | V (mirror) |
| Keep the set open, narrow by elimination | Ward, Sobek, Liker, Cristiano, "Toyota's Principles of Set-Based Concurrent Engineering", *MIT Sloan Mgmt Review* 40(2), 1999 | H |
| A gain off the constraint is no gain; re-check after each change | Goldratt and Cox, *The Goal*, 1986 (five focusing steps) | V (secondary) |
| A gain is capped by the share of time the part is used | Amdahl, AFIPS SJCC 1967 | V (secondary) |
| Sweep every resource, not where the tools are familiar | Gregg, "Performance Methodology", brendangregg.com (USE, streetlight anti-method) | V |
| Check every place with the same weakness | Yokoten, Lean Enterprise Institute, lean.org | S |
| Rank by cost of delay over duration | Reinertsen, *The Principles of Product Development Flow*, 2009 (CD3) | S |
| Estimates are ranges, wider for earlier and larger options | McConnell, *Software Estimation*, 2006, the cone of uncertainty | S |

KT's online material names no "enhancing" or "capture" step; the skill does not claim one. Kephart and Chess 2003
(autonomic computing) was found as a citation only and is cited nowhere until A2 picks a loop.

**Seams** (deepening pass)

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| `opportunity-analysis` skill | headings: Case, Candidates, Further, Latent, Extensions, Rank, Propose, Sources; Logbook and Cleanup by name from `problem-analysis` | the widening method | prose, loaded by one agent |
| `problem-analysis` `## Propose` | the small-fix bar; `propose` under it, `hand over` over it | where proposals stop for the problem analyst | prose |
| the case | `case: <state thread> · logbook <path> · causes <n> · bar <slices>, <minutes>, <passes>` | what crosses from one analyst to the other through the pilot | prose message |
| `pilot-opportunity-analyst` agent | brief in: the case, repository, scratchpad; out: proposal id and ticket ids, or `no opportunity:` | the analysis | prose agent |
| `authorKind` / `ownerOf` | `-> 'opportunity-analyst'` | the new kind | in-process |

Deletion test: every module survives. The crew kind spread over five lists (JS, CSS, Rust, JSON) is the codebase's
pattern for each of the ten kinds; folding it behind one generated list is not asked for, so there is no fold slice.
The logbook and cleanup rules would duplicate across two skills; they stay in `problem-analysis` and are named.

## 4. Ubiquitous language

- **Case**: the finished problem analysis handed over: its state thread, logbook and confirmed causes.
- **Small-fix bar**: the line under which the problem analyst still proposes (A1).
- **Opportunity**: a proposal row the opportunity analyst found, of one kind: fix, further, latent or extension.
- **Rung**: one step of "a bit further" past the chosen fix, with its own cost and gain.
- **Latent gain**: another instance of the confirmed weakness, sized, found by search not by accident.
- **Rooted in**: the cause or IS / IS NOT row an opportunity grows from.

## 5. Locked decisions

- **L1 A new crew agent and a new skill**, as ADR 0237 L1-L2 made the problem analyst: `pilot-opportunity-analyst` on Opus preloads `opportunity-analysis`. Rejected: a widening step inside `problem-analysis`, which makes one Opus agent hunt and widen in one context and loses the user's split.
- **L2 The pilot spawns it on `case:`** *(B3)*. Nesting stops at two levels below main and the problem analyst's children are read-only, so it cannot spawn one. Rejected: the problem analyst posting a stub proposal that the second appends to, which leaves two owners on one item.
- **L3 The problem analyst decides the bar** from its own `## Decide` estimate and logbook times, and puts the numbers in `case:`; the pilot checks them against the logbook. Rejected: the pilot judging the bar, which means reading the logbook in its own context.
- **L4 Freedom bounded by cleanup** *(B4)*, ADR 0237 L4 reused: it may build and measure in worktrees `pilot worktrees add --run opportunity-<stamp>` and temp dirs it makes. Rejected: read-only research, which makes every latent gain a guess.
- **L5 One proposal per case** *(B5)*, all four kinds in one table, Yes / Change; Change takes "only rows 1, 3". Rejected: one proposal per kind, four items for one case.
- **L6 A new owner and author kind `opportunity-analyst`**, so it waits on and owns its threads and tickets, as ADR 0237 L5. Its state thread is not limited to one per deck: analyses are one at a time, so cases arrive one at a time.
- **L7 Children**: `Explore`, `pilot:pilot-explorer`, `pilot:code-explorer`, `pilot:docs-lookup`, at most 3 at once, none spawning; the orchestration budget gains a line.
- **L8 Prose is pinned structurally only** (ADR 0180): frontmatter, headings, roster lists; behaviours on prose are `read` or `run`.
- **L9 No opportunity is no failure**: a case where nothing past the fix holds up returns `no opportunity:` and the fix row alone is proposed.
- **L10 Grilling depth: forks** *(assumed)*: `itm_2acacff11a85` closed by the deck's 20-minute default with no answer from the user, not by their press.
- *Seam rename (fix round, F4)*: the problem analyst's `handover:` message is `case:` throughout, since GLOSSARY.md lists "handover" under Hand-off as Avoid; the locked decisions are unchanged.

## 6. Assumed decisions

- **A1 The small-fix bar** (`itm_93022e711ab2`). Default: hand over when the chosen fixes total > 3 slices, or the logbook spans > 60 min, or a second pass through Causes ran. Cost: a quick 2-slice fix found in 20 min is not widened. Rejected: always (an Opus run after every one-line fix); slices only (a long hunt for a tiny fix is not widened).
  User (typed) on itm_93022e711ab2: "3 slices, 15 mins". Overrides the 60-min default; with the pilot.
  Verdict: stands — user locked the bar on itm_93022e711ab2: over 3 slices, or logbook span over 30 min, or a second Causes pass; overridden: at 30 min it runs after most analyses
- **A2 How far it goes unasked** (`itm_283d3ba3531c`). Default: proposals only; rows typed and rooted so a later loop can chain from them. Cost: nothing improves while the user is away. Rejected: posting tickets unasked; chaining new analyses, which needs a spend cap first.
  User pressed "Proposals only (default)" on itm_283d3ba3531c.
  Verdict: stands — user pressed proposals only on itm_283d3ba3531c
- **A3 QA environment** (`itm_aab8393dd118`). Default: scratch deck, the seeds with a new sibling slowness, and the real deck-press analysis. Cost: one Opus run (~45 min) in QA. Rejected: seeds only, which proves finding, not judgement.
  User (typed): "its real case can be looking for performance gains in this codebase, with the given problem from earlier - choose whatever you want". Settles the default: the real case is this repository's deck-press analysis, widened for performance gains.
  Verdict: stands — user's answer on itm_aab8393dd118 matches the default
- **B3-B5** are L2, L4, L5, taken by the architect for the pilot's verdict.

## 7. Out of scope

- A case with no confirmed cause: its strategies stay the pilot's (ADR 0237).
- Autonomous tickets or chained analyses (A2's rejected paths).
- Folding the crew-kind lists into one generated list.
- Changing `diagnosing-bugs` or how a fixer loads it.
- Measuring the live deck or its store.

## 8. Slices

Width 3; longest stem 3

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | The deck knows an opportunity analyst: its byline and its own threads | 7, 10 | `deck/items.mjs`, `deck/ui/deck.css`, `deck/rune/src/theme.rs`, `deck/rune/theme.json`, `deck/rune/tests/deck/theme.rs`, `deck/test/author.test.mjs`, `deck/test/owner.test.mjs`, `deck/test/wait-as.test.mjs`, `hooks/test/owner-hooks.test.js` | – | typescript, rust, security | [S1](slices/S1.md) |
| S2 | A confirmed cause read by opportunity-analysis comes out as ranked, cited opportunities | 3, 4, 5, 6, 7, 8 | `skills/opportunity-analysis/SKILL.md` (new) | – | typescript, security | [S2](slices/S2.md) |
| S3 | A seeded case handed to the opportunity analyst ends in its proposal | 3, 7, 9, 10 | `agents/pilot-opportunity-analyst.md` (new), `agents/pilot.md`, `rules/orchestration.md`, `scripts/test/pilot-agents.test.mjs`, `crew-voice.test.mjs`, `cd-shape-wording.test.mjs`, `measure-prompt.test.mjs`, `fixtures/init-enabled.json`, `README.md`, `GLOSSARY.md` | S1 (`opportunity-analyst` owner kind), S2 (`opportunity-analysis` skill) | typescript, security | [S3](slices/S3.md) |
| S4 | A large fix is handed over, a small one still proposed | 1, 2 | `skills/problem-analysis/SKILL.md`, `agents/pilot-problem-analyst.md`, `agents/pilot.md`, `scripts/test/measure-prompt.test.mjs` | S3 (`agents/pilot.md`, the case) | typescript, security | [S4](slices/S4.md) |
| S5 | A sibling slowness seeded for the latent-gain search, and the ADR | 5, 11 | `fixtures/debug-repo/src/stock.js` (new), `fixtures/debug-repo/bench.js`, `fixtures/debug-repo/PLANTED.md`, `scripts/test/debug-repo.test.mjs`, `docs/adr/NNNN-opportunity-analyst.md` (new), `docs/adr/README.md` | – | typescript | [S5](slices/S5.md) |

The walking skeleton is S1 and S2, then S3: a seeded case handed straight to the new agent comes out as its proposal.
S4 then moves the trigger, and S5 gives the latent search a target.

red team:
- S3's agent reads a case S4's problem analyst emits: two slices each half-building the case. The case's shape is S3's brief Interface, stated once; S4 names it as `S3's case`.
- S3 and S4 both edit `agents/pilot.md` and the pilot's size pin; S4 after S3, and both after `feat/fundamentalist-evidence` lands (merge, never rebase).
- S4 edits `problem-analysis`'s `## Propose`, pinned at `pilot-agents.test.mjs:250-272` for `## Causes` and `## Confirm` only; S4 leaves those sections and the `no cause:` wording, so the pin holds.
- S2's Latent step could grow its own cleanup rules beside `problem-analysis`'s: S2 names them and S3's agent runs `problem-analysis`'s `## Cleanup`.
- Spec 1's seeded evidence needs a case over the bar, which no seed is; S4's run forces it with the bar's numbers in a stated scratch logbook, and QA's real case (A3) is the unforced one.
- Size: S3 is about 150 agent lines and 50 roster and pin lines, under 400.

## 9. Acceptance evidence

On a scratch deck, `fixtures/debug-repo` copied to a scratch dir:
1. The seeded bug: the problem analyst proposes it; no opportunity analyst is spawned (spec 2).
2. The slowness case, forced over the bar: `case:` reaches the pilot, which spawns the opportunity analyst (spec 1).
3. Its state thread opens, one reply per step (spec 10); the logbook shows >= 2 candidates per cause and an explorer spawn (spec 3).
4. Its proposal: the fix, >= 2 `further` rungs, the `stock.js` sibling as a `latent` row with a measured before, extensions each rooted (spec 4-7).
5. Snapshots match (spec 9).
6. The real deck-press analysis: the user reads the proposal and keeps or drops each row (spec 11).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | `slice/opportunity-analyst-s1` | – | – | – | 7, 10 |
| S2 | planned | `slice/opportunity-analyst-s2` | – | – | – | 3, 4, 5, 6, 7, 8 |
| S3 | planned | `slice/opportunity-analyst-s3` | – | – | S1, S2 | 3, 7, 9, 10 |
| S4 | planned | `slice/opportunity-analyst-s4` | – | – | S3 | 1, 2 |
| S5 | planned | `slice/opportunity-analyst-s5` | – | – | – | 5, 11 |
| feature | planned | `feat/opportunity-analyst` | – | – | S1-S5 | 1-11 |
