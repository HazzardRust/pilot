# debugging-workflow: Problem analysis, from a deep problem to measured causes and proposed tickets

Ticket `itm_775967260915` · base `hazzardrust-pilot` (7906c32b) · ADR 0237 (the landing numbers it) · re-cut of eef74ef8 on Gate 1 `itm_861aef3be50d` (Not yet)

Gate history: the user's Sign off press on `itm_861aef3be50d` was on the first design (eef74ef8, 4 slices), not this re-cut; that gate is closed as superseded, and this design is unsigned.

## Overview

- **What changes**: A deep problem you report, such as a bug or a slowness, goes to a problem analyst. It specifies the problem, proves its causes and proposes one ticket per cause for your yes. Its method follows Kepner-Tregoe and the debugging literature, and cites a source for every rule.
- **Why**: Problems were hunted ad hoc in the pilot's own context, and a plausible cause was fixed before anyone measured it.
- **What you'll notice**: A proposal on the deck naming each cause, the evidence that confirms it, the fix chosen and the fixes rejected, and each ticket's size. Slowness is measured on a copy of your deck.
- **Can it be undone**: Two-way door; it adds an agent, two cited skills, a scratch-deck option and a test fixture.

## 1. Problem

"pilot doesnt exactly have a debugging workflow yet ... by the literature." At Gate 1 the user widened it: "it should
be 'problem analysis' ... called in during instances where there is a deep problem at hand that needs a solution. this
includes debugging. this isnt general information gathering - that is for the explorer. this is instead for taking a
problem and turning it into tickets ... it should run tests, and have complete freedom, build things, as long as it
cleans up after itself. it will present it's findings and propose a ticket." They also pointed to the Kepner-Tregoe page.

**Scope (rigid).**
- **In**: a deviation from expected behaviour whose cause is unknown and that the user wants solved, such as a bug, a
  slowness, a recurring failure or a process that keeps going wrong (KT: "a deviation ... where the cause is unknown").
- **Out**, each to its owner:
  - a fact lookup → explorer
  - a new feature with no deviation → grilling and the architect
  - a fix whose cause is already known → straight to a ticket
  - a repository health sweep → auditor
  - the fix itself → the ticket's run

## 2. Spec

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | The pilot sends an in-scope problem to `pilot:pilot-problem-analyst`, and neither the explorer nor the pilot analyses it. The scope line above is in `agents/pilot.md` and in the analyst's description. | Roster pins are green. On the seeded bug, the pilot's transcript opens 0 files under `fixtures/debug-repo/src/`. |
| 2 | The `problem-analysis` skill runs these steps in order: appraise (concerns, priority by impact) → specify IS/IS NOT (what, where, when, extent) → distinctions and changes → possible causes tested against the specification → confirm the true cause by experiment → decide the fix (MUSTs and WANTs over at least 2 alternatives) → potential problems of the fix (risk and trigger) → propose. Every rule cites its source. | 0 uncited rules on a read. Every source is in §3 with its status, and 0 are `not found`. |
| 3 | No cause is proposed before it is confirmed. The logbook holds the IS/IS NOT table before the first hypothesis, and the confirming experiment (the change that turns the loop green or moves the timing) before the proposal. | Seeded bug: 0 timestamps out of that order in the logbook, and 1 quoted experiment diff per confirmed cause. |
| 4 | The analyst has freedom with cleanup. It may run tests, build, write files and start processes in worktrees and temp dirs it creates. It never touches the shared checkout, another session's tree, a remote, or the live deck store. Cleanup is shown by an opening and a closing snapshot in the logbook (`git worktree list`, `git branch -a`, `git stash list`, the shared checkout's `git status --porcelain`, `pilot ps`). | On each seeded hunt the two snapshots are identical, and 0 of the temp dirs it named are left. |
| 5 | A slowness is measured on a copy. For the deck that is `pilot deck --scratch --seed-store <bundle>` from `pilot store export`; elsewhere a worktree or a seeded fixture. It takes at least 10 runs, gives the median and spread, and notes the environment. | Seeded slowness: the live `deck.json` sha256 is unchanged and the logbook has 10 or more timings. A test shows a seeded scratch deck serving the bundle's items. |
| 6 | The proposal carries the before (a red loop or a median). The ticket it becomes carries the after as its spec evidence (the same command green, or a median under a bar). The fixer builds it red then green with `diagnosing-bugs`. | Seeded bug and slowness: each row has a before value, and its ticket names the after bar. |
| 7 | The analyst ends with one `question` with `proposal: true`, options Yes and Change, in ticket-making's table (Found from `pilot tickets --open`). It has one row per concern with a confirmed cause, each giving the cause, an IS/IS NOT summary, the chosen fix, the rejected fixes, a risk with its trigger, and an estimate *(A2)*. | Seeded two-concern problem: 1 proposal with 2 rows, byline `problem-analyst`. |
| 8 | A concern with no confirmed cause gets no row. The ranked hypotheses and what was tried go to `main`, with at least 3 strategies for going on, ranked by return on cost (changed at Gate 2 by the user); a second total failure against IS / IS NOT ends the concern here. | Seeded non-reproducible symptom: 0 rows and 1 message naming what was tried. |
| 9 | `fixtures/debug-repo/` seeds a bug, a slowness, a non-reproducible symptom and a two-concern problem, each a line in `PLANTED.md` (practitioner: Zeller's seeded defects; `fixtures/audit-repo`). | `npm test` goes red on the bug. The slow path's median is at least 10x the fast path's. `PLANTED.md` has 4 lines. |
| 11 | At most one analyst runs at a time, on the whole deck. The analyst opens one state thread (kind per A4) before any work, gives a reply at each step's end and closes it when it ends. The deck refuses a second open state thread and names the open one. The pilot checks before spawning and tells the user the open thread's id. | Deck test: the second post is refused with the first's id, and posts once that is resolved. Seeded run: the thread is open throughout the analysis and 0 analyst threads are open after it. |
| 12 | The analyst posts and owns `question` threads (grilling the user mid-analysis) and `walkthrough` threads (human-only steps), and waits on them as `problem-analyst`. It owns its proposal too, and on Yes it posts the tickets itself per ticket-making. It reports to the deck through its threads and to `main` as the pilot's subagent. | Test: `ownerOf` gives `problem-analyst` and `pilot wait --as problem-analyst` is accepted. Seeded run: 1 walkthrough answered, 1 ticket posted on Yes, 1 hand-back to main. |
| 13 | The analyst may spawn at most 3 children at once, from `Explore`, `pilot:pilot-explorer`, `pilot:code-explorer` and `pilot:docs-lookup`, none of which spawns. That is two levels below main. | `Agent(...)` pin names exactly those 4. `rules/orchestration.md` budgets the analyst 3. |
| 10 | `diagnosing-bugs`, the debugging case, cites every rule and requires a measured cause. | 0 rules without a citation on a read, and `checkProvenance` reports 0 failures. |

Cannot mean here: "seen in the run record". An analysis has no run, so the logbook is its record (L6).

## 3. Findings

**What exists**
- `skills/diagnosing-bugs/SKILL.md` (147 lines) is Pocock's skill, vendored (`vendor/methodology.md:75`). Its six phases are: loop, reproduce and minimise, hypotheses, instrument, fix, cleanup. Perf gets one line (:121) and nothing is cited. It is loaded on demand by the implementer (`agents/pilot-implementer.md:95,172`), QA (`pilot-qa.md:178`) and the lander (`pilot-lander.md:41`), and named in a co-pilot fix brief (`pilot-co-pilot.md:61`); see ADR 0175 and ADR 0180 L3.
- `agents/pilot-auditor.md` is the nearest existing feature. It measures in a detached worktree and removes it, logs one command and its output per row, and ends in deck items.
- A proposal is a `question` with `proposal: true`, no `ticket`, and options Yes / Change (`agents/pilot.md:54`, `skills/ticket-making/SKILL.md:76`), enforced at `deck/store-core.mjs:516`. Any author may post one, and `ownerOf` gives a non-owner's item to the pilot (`deck/items.mjs:412`).
- Bylines come from `AUTHOR_KINDS` (`deck/items.mjs:350`; an unlisted kind reads `other`), with colours in `deck/ui/deck.css:29,516`, pinned by `deck/test/author.test.mjs:30`.
- `pilot deck --scratch [--seed-run]` is at `bin/pilot.mjs:350` and `deck/scratch.mjs:72`. `packBundle` and `unpackBundle` (`deck/store-bundle.mjs:65,166`) are the store export's checked format.
- The roster is pinned at `scripts/test/pilot-agents.test.mjs:29`, `crew-voice.test.mjs:18`, `cd-shape-wording.test.mjs:13` and `fixtures/init-enabled.json:116`, with a diagram in `README.md:153`.
- ADR 0180 forbids phrase tests, so prose behaviours are `read` or `run`.
- Base CI was red before this run: `deck/test/launch.test.mjs:159` (run 46385898537, 1 fail).

**Sources** (checked 2026-11-30; "headings" means the table of contents was read, not the text)

| Rule it grounds | Source | Status |
| --- | --- | --- |
| Problem = deviation with unknown cause; appraise concerns by impact; specify IS/IS NOT; distinctions and changes; test causes against the spec; confirm; decide (MUST/WANT); potential problems | Kepner-Tregoe, "The Kepner-Tregoe Method" (kepner-tregoe.com, read 2026-11-30); Kepner & Tregoe, *The New Rational Manager*, Princeton Research Press 1981, ch. 2 (publisher PDF excerpt) | verified (page text; book via excerpt and search) |
| Reproduce first, in its environment | Zeller, *Why Programs Fail*, 2nd ed., Morgan Kaufmann 2009, ch. 4 §4.1-4.2; Agans, *Debugging: The 9 Indispensable Rules*, AMACOM 2002, rule 2 | verified (headings; Agans secondary) |
| Look, don't guess; measure | Agans rule 3; Knuth, "Structured Programming with go to Statements", *ACM Computing Surveys* 6(4), 1974 | verified |
| Scientific method and a logbook | Zeller 2009 ch. 6 §6.2-6.3, §6.5; *The Debugging Book*, "Introduction to Debugging"; Agans rule 6 | verified (headings + free text) |
| Several hypotheses at once | Chamberlin, "The Method of Multiple Working Hypotheses", *Science* 15 (1890), repr. 148 (1965) | verified |
| One change at a time; divide and conquer | Agans rules 5 and 4 | verified (secondary) |
| Minimise the failing input | Zeller & Hildebrandt, *IEEE TSE* 28(2), 2002; Zeller 2009 App. A.1 | verified (via Debugging Book) |
| A cause is the difference whose change removes the failure | Zeller 2009 ch. 12 §12.1-12.2 | partly: headings only |
| Verify the fix | Agans rule 9; Zeller 2009 ch. 15 §15.3-15.4 | partly for Zeller |
| Regression test red then green | Beck, *Test-Driven Development: By Example*, 2002 | partly |
| Perf: no streetlight or random change; a baseline first; USE | Gregg, *Systems Performance*, 2nd ed., 2020, ch. 2 §2.5.1, §2.5.9; brendangregg.com/methodology.html | partly |
| Perf: repeat runs and report the spread | Georges, Buytaert, Eeckhout, OOPSLA 2007 | verified |
| Perf: the environment biases a measurement | Mytkowicz et al., ASPLOS 2009 | verified |

KT left out: potential opportunity analysis (not a problem); implementing and validating the fix (the ticket's run, L3);
the Performance System (organisational). A rule with no source does not ship.

**Seams** (deepening pass: every module survives the deletion test, so there is no fold slice)

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| `problem-analysis` skill | step headings: Appraise, Specify, Distinctions and changes, Causes, Confirm, Decide, Potential problems, Propose, Logbook, Cleanup, Sources | the general method; it loads `diagnosing-bugs` for a bug or slowness | prose, loaded by the analyst |
| `diagnosing-bugs` skill | Reproduce, Measure, Cause, Propose \| Fix, Before and after, Performance, Logbook, Sources | Pocock's phases, cited | prose, loaded by 4 agents |
| `pilot-problem-analyst` agent | brief in (problem in the user's words, repository, logbook path, scratchpad); out: 1 proposal id or a no-cause message | the analysis | prose agent |
| `startScratch` | `startScratch({ port, seedRun, seedStore }) -> { url, pid, dir, open }` | unpacking a bundle into the scratch dir | local-substitutable |
| `authorKind` | `authorKind(type) -> AUTHOR_KINDS member` | `problem-analyst` | in-process |

## 4. Ubiquitous language

- **Problem**: a deviation from expected behaviour whose cause is unknown (KT). Not a question, a feature or a known fix.
- **Concern**: one separable part of a problem after appraisal; each confirmed concern becomes one proposal row.
- **Specification**: the IS/IS NOT table (what, where, when, extent), written before any hypothesis.
- **Confirmed cause**: the change whose experiment turns the loop green or moves the timing past the bar.
- **Logbook**: the analysis's ordered, timestamped record, opened and closed with the cleanup snapshot.
- **Before / after**: the loop's verdict or median before and after the fix. The proposal holds the before, the ticket the after.

## 5. Locked decisions

- **L1 Two skills**: `problem-analysis` is new and pilot-own; `diagnosing-bugs` is adapted in place as the bug case *(re-cut: A3)*. Fixers keep loading `diagnosing-bugs` alone.
- **L2 `pilot-problem-analyst` is a crew agent on Opus** *(re-cut: renamed from debugger)*. It preloads `problem-analysis` and loads `diagnosing-bugs` on demand. Tools: Read, Grep, Glob, Bash, PowerShell, Edit, Write, Skill (to load `diagnosing-bugs`), SendMessage, ToolSearch, `deck_post`, `deck_reply`, and `Agent(Explore, pilot:pilot-explorer, pilot:code-explorer, pilot:docs-lookup)`, at most 3 children at once, none of which spawns (spec 13). Rejected: Sonnet, because a wrong cause costs a whole run.
- **L3 The fix and the after belong to the ticket's run**. The analyst fixes nothing on any branch, and its rows carry the after bar.
- **L4 Freedom bounded by cleanup** *(re-cut: was scratch-worktree only)*. The analyst may do anything locally in worktrees (`pilot worktrees add --run analysis-<stamp>`) and temp dirs it creates, and removes them. Cleanup is evidenced by identical opening and closing snapshots (spec 4). It never touches the shared checkout (global CLAUDE.md), another session's tree, a remote, or the live deck store. Rejected: read-only, since the user asked for freedom; and unbounded, since a push reaches a shared remote.
- **L5 The analyst owns what it posts** *(re-cut 2: overturns "the pilot's after posting")*. `problem-analyst` joins `OWNER_KINDS` and `AUTHOR_KINDS` (`deck/items.mjs`), and the wait usage follows from `deck/wait.mjs:61`. On Yes it posts the tickets itself, as the auditor does. Rejected: the pilot owning them, since the user asked for the analyst to grill and hand off mid-analysis.
- **L6 The logbook is a file at the brief's path**; its text goes into each ticket body on Yes. Rejected: a `report` item.
- **L7 `--seed-store <bundle>` reuses `unpackBundle`'s checks** and writes only into the scratch dir.
- **L8 Prose is pinned structurally only** (ADR 0180).
- **L9 Grilling depth: forks** *(assumed)*. The deck took the default; the user never pressed it.
- **L10 One analyst per deck, enforced in `postItem`** (`deck/store-items.mjs`): a second open state thread from a problem analyst is refused, naming the open one. Rejected: prose in `pilot.md` alone, which enforces nothing; and a limit per repository, since the user said one at a time.
- **L11 A state thread left open is the pilot's to close**: on the analyst's completion notice, if its thread is still open, the pilot takes it and resolves it `abandoned: <why>`. Rejected: deck liveness code, since the pilot always gets the notice.

## 6. Assumed decisions

- **A1 Skill + agent split, skill adapted in place** (deck `itm_b0b03647003f`). Default: skill + debugger agent. Cost: the
  vendored skill drifts from upstream. Rejected: agent only, skill only, a new skill.
  Deck (2026-11-30): "Assumed: Skill + agent (default) (no answer 20 min)". The deck took the default, not the user's
  press, so A1 stays assumed for the verdict, and L1 stands on it.
  Re-cut: superseded by A3 for the skill question; the agent half stands as L2.
  Verdict: stands — its agent half is L2; its skill half is superseded by A3
- **A2 One problem, several tickets** (deck `itm_89281223ec20`). Default: one proposal with a row per confirmed concern.
  Cost: one report may yield 2-3 tickets. Rejected: always one ticket per problem.
  Verdict: stands — the user's words on itm_89281223ec20: rows can be arbitrary, tickets merge later
  Settled by the user's typed words: "it can be arbitrary because we are able to merge tickets later".
- **A4 The state thread is a `report` from the analyst** (deck question posted with this re-cut). Default: an existing standing kind, so it sits outside Yours and holds no Stop turn, with no new renderers. Rejected: a new `analysis` kind, which touches `items.mjs`, `render-parts.mjs`, `view/reply.mjs`, `tools.mjs` and the Rune deck. The logbook stays a file whose path is in the thread body; the step milestones are replies (L6).
  Verdict: stands — the user pressed it on itm_89601e18ff90
  Settled by the user's option press.
- **A3 A new `problem-analysis` skill, with `diagnosing-bugs` as its bug case** (deck `itm_f0ce376a1767`). Default: yes.
  Cost: two skills to keep consistent and one more slice. Rejected: folding KT into `diagnosing-bugs`.
  Verdict: stands — the user pressed it on itm_f0ce376a1767
  Settled by the user's option press.
- **Revised spec (§2)** (deck `itm_1a7daf723025`): settled by the deck's 20-minute default, not the user's press, so
  §2 stands *assumed*. The user's one line since the re-cut, "take the light bits as well": KT decision analysis
  (MUSTs and WANTs over 2+ candidate fixes, the rejected shown) and potential problem analysis (risk and trigger per
  ticket) are steps of spec 2 and of S1's skill, checked by S1 behaviour 5.

## 7. Out of scope

- A CI-log reader or host poller (ADR 0175 L11).
- The analyst fixing, pushing or opening a PR.
- KT decision analysis for anything but choosing a proposed fix, and potential opportunity analysis.
- Changing when fixers load `diagnosing-bugs`.
- The base's red `launch.test.mjs:159`.

## 8. Slices

Width 3; longest stem 3

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | A problem handed to problem-analysis comes out specified, confirmed and proposed | 2, 3, 4 | `skills/problem-analysis/SKILL.md` (new) | – | typescript, security | [S1](slices/S1.md) |
| S2 | The bug case's every rule cites its source | 5, 6, 10 | `skills/diagnosing-bugs/SKILL.md`, `vendor/methodology.md` | – | typescript, security | [S2](slices/S2.md) |
| S3 | A scratch deck seeded from a store export | 5 | `deck/scratch.mjs`, `bin/pilot.mjs` (also the `wait --as` help line), `deck/test/scratch-seed.test.mjs` | – | typescript, security | [S3](slices/S3.md) |
| S4 | One analyst at a time, owning the threads it posts | 11, 12 | `deck/items.mjs`, `deck/store-items.mjs`, `deck/ui/deck.css`, `deck/rune/src/theme.rs`, `deck/test/author.test.mjs`, `deck/test/analyst-one-open.test.mjs` (new), `hooks/test/owner-hooks.test.js` | – | typescript, security | [S4](slices/S4.md) |
| S5 | A seeded bug reported to the pilot ends in the analyst's proposal | 1, 4, 7, 12, 13 | `agents/pilot-problem-analyst.md` (new), `agents/pilot.md`, `rules/orchestration.md`, `scripts/test/pilot-agents.test.mjs`, `crew-voice.test.mjs`, `cd-shape-wording.test.mjs`, `crew-wait.test.mjs`, `fixtures/init-enabled.json`, `README.md`, `GLOSSARY.md`, `fixtures/debug-repo/` (new) | S1 (`problem-analysis` skill), S4 (`problem-analyst` owner kind) | typescript, security | [S5](slices/S5.md) |
| S6 | Seeded slowness, non-reproducible and two-concern problems, and the ADR | 5, 7, 8, 9 | `fixtures/debug-repo/` (seeds, `PLANTED.md`), `docs/adr/0237-debugging-workflow.md` (new), `docs/adr/README.md` | S5 (`fixtures/debug-repo/PLANTED.md`) | typescript | [S6](slices/S6.md) |

The walking skeleton is S1 and S4, then S5: the method, then a real problem carried through it to a proposal.

red team:
- S5's agent preloads S1's skill, so S5 after S1 (it was S1 standalone before; it would have half-built the seam).
- S1's Specify step and S2's Reproduce step could each grow their own loop rules, two halves of one seam. S1 defers reproduce and measure to `diagnosing-bugs` for a bug or slowness, and S2 owns them.
- L4's freedom could leak into the shared checkout through a relative path. S5's agent names the snapshot commands and its tree paths are absolute.
- S3 writes the `--as problem-analyst` help line before S4 adds the kind; both land before the feature PR, so it is never shipped wrong (red team 2).
- Overlap: the live itm_5af1c841b6bc also writes `bin/pilot.mjs` (S3) and `deck/store-items.mjs` (S4). The landing order decides who rebases. The queued itm_8c7c61aa0bd5 has no plan on the base, and its spec names view building only.
- Size: S5 is about 150 agent lines, 60 roster and test lines, 80 fixture lines, which fits under 400.

## 9. Acceptance evidence

On a scratch deck with `fixtures/debug-repo` cloned to a scratch dir:
1. The user reports the seeded bug. The pilot spawns the analyst and opens no fixture source (spec 1).
2. The logbook shows the snapshot, then IS/IS NOT, then the ranked causes tested against it, then the confirming experiment, then the decision, then the closing snapshot (spec 2, 3, 4).
3. The proposal shows a row with the cause, the before and the fixes rejected, under byline `problem-analyst` (spec 6, 7).
4. The two-concern problem gives 1 proposal with 2 rows (spec 7).
5. The slowness gives 10 or more timings from a `--seed-store` deck, and the live store's sha256 is unchanged (spec 5).
6. The non-reproducible symptom gives 0 rows and 1 message (spec 8).
7. After all four, the opening and closing snapshots match (spec 4).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | `slice/debugging-workflow-s1` | – | – | – | 2, 3, 4 |
| S2 | planned | `slice/debugging-workflow-s2` | – | – | – | 5, 6, 10 |
| S3 | planned | `slice/debugging-workflow-s3` | – | – | – | 5 |
| S4 | planned | `slice/debugging-workflow-s4` | – | – | – | 11, 12 |
| S5 | planned | `slice/debugging-workflow-s5` | – | – | S1, S4 | 1, 4, 7, 12, 13 |
| S6 | planned | `slice/debugging-workflow-s6` | – | – | S5 | 5, 7, 8, 9 |
| feature | planned | `feat/debugging-workflow` | #178 | – | S1-S6 | 1-13 |
