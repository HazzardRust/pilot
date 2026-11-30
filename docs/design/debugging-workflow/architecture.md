# debugging-workflow: a bug or a slowness is hunted to a measured cause, then proposed as a ticket

Ticket `itm_775967260915` · base `hazzardrust-pilot` (7906c32b) · ADR NNNN (the landing numbers it)

## Overview

- **What changes**: A reported bug or slowness goes to a dedicated hunter that reproduces it, measures it and proves its cause, then proposes a ticket for your yes. The debugging method it follows cites a published source for every rule.
- **Why**: Bugs were hunted ad hoc in the pilot's own context, and a plausible cause was fixed before anyone measured it.
- **What you'll notice**: A proposal on the deck naming the cause, the measurement that shows it, the fix and its size. Slowness is measured on a copy of your deck, never the live one.
- **Can it be undone**: Two-way door; it adds an agent, a scratch-deck option and a test fixture, and rewrites one skill.

## 1. Problem

"pilot doesnt exactly have a debugging workflow yet ... a debugging workflow should be by the literature." The user
wants a method grounded in the debugging literature. Later: "can it just go find the bug and write a ticket? or a
ticket proposal rather". Today the pilot hunts in its own context, a plausible cause is fixed before it is measured,
and the hunt's reads crowd out the run it is meant to be directing.

## 2. Spec

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | The pilot gives a bug or slowness the user reports to `pilot:pilot-debugger`, which preloads `diagnosing-bugs`. The pilot hunts none itself. | The rule is in `agents/pilot.md`, and its `Agent(...)` list and Models table name the debugger (roster pins green). On the seeded bug, the pilot's own transcript opens 0 files under `fixtures/debug-repo/src/`. |
| 2 | `diagnosing-bugs` names its steps in order: reproduce, measure, cause, then propose for a hunter or fix for a fixer, then before and after. Each rule cites author, title and chapter or section. | 0 uncited rules on a read (fundamentalist and QA). Every source is in §3's table with its URL and status. 0 sources marked `not found`. |
| 3 | No proposal and no fix is made before a measured cause. The logbook records, in order: the loop command and its output, at least 3 ranked falsifiable hypotheses, and the cause as a counterfactual experiment (the one change that turns the loop green), made only in a detached scratch worktree that is removed afterwards. | Seeded bug: the logbook's measurement entry is timestamped before its first experiment edit. The experiment's diff is quoted. `pilot worktrees` lists no debug tree afterwards. |
| 4 | A slowness is measured on a copy. For the deck, `pilot deck --scratch --seed-store <bundle>` runs on a bundle from `pilot store export`. For another repository, a scratch worktree or a seeded fixture is used. The skill asks for at least 10 runs, reports the median and spread, and records the environment. | Seeded slowness: live `~/.claude/pilot/deck.json` has the same sha256 before and after. The logbook names the scratch setup and holds 10 or more timings. Test: a seeded scratch deck serves the bundle's items, and the live store is unread. |
| 5 | The proposal carries the before: the red loop command, or the median timing. The ticket it becomes carries the after as its spec evidence: the same command green, or a median under a stated bar. The fixer's `diagnosing-bugs` fix step builds it red then green. | Seeded bug and slowness: each proposal shows a before value and the ticket body names the after bar. |
| 6 | The debugger ends with one `question` with `proposal: true`, options Yes and Change, in ticket-making's table shape (Found from `pilot tickets --open`): cause, evidence, fix and estimate. It changes nothing in any checkout or branch of the repository. | Seeded bug: 1 proposal item, byline `debugger`. `git status --porcelain` and `git branch -a` are identical before and after. |
| 7 | A hunt that cannot build a red-capable loop, or reaches no cause within its budget, posts no proposal. It sends the ranked hypotheses and what it tried to `main`. | Seeded non-reproducible symptom: 0 proposals and 1 message naming what was tried. |
| 8 | `fixtures/debug-repo/` seeds one bug, one slowness and one non-reproducible symptom, each listed in `PLANTED.md` (practitioner: Zeller's seeded-defect exercises; this repository's `fixtures/audit-repo` pattern). | `npm test` in the fixture goes red on the bug. The slow path's timing is at least 10x the fast path's. The fixture reads clean under `PLANTED.md`'s 3 lines. |

Cannot mean here: "seen in the run record". A hunt has no run, so its record is the logbook (L6). "Fix" by the
debugger is also out: the ticket the proposal becomes owns the fix and the after-measurement (L3).

## 3. Findings

**What exists**
- `skills/diagnosing-bugs/SKILL.md` (147 lines) is vendored from Pocock (`vendor/methodology.md:75`). It has phases 1 to 6:
  loop, reproduce and minimise, 3 to 5 hypotheses, instrument, fix and regression test, cleanup. Perf gets one line, at :121. It cites nothing.
- It is loaded on demand by the implementer (`agents/pilot-implementer.md:95,172`), QA (`agents/pilot-qa.md:178`) and the lander
  (`agents/pilot-lander.md:41`), and named in a co-pilot fix brief (`agents/pilot-co-pilot.md:61`): ADR 0175 L6/L7, ADR 0180 L3.
- `agents/pilot-auditor.md` is the closest feature. It measures read-only in a detached scratch worktree
  (`pilot worktrees add --detach`, removed after), keeps a command and its output per row, and ends in deck items.
- A proposal is a `question` with `proposal: true`, no `ticket`, and options Yes / Change (`agents/pilot.md:54`,
  `skills/ticket-making/SKILL.md:76`). `deck/store-core.mjs:516` enforces the shape. Any author may post one, and a
  non-owner author's item belongs to the pilot (`ownerOf`, `deck/items.mjs:412`).
- `AUTHOR_KINDS` (`deck/items.mjs:350`) names bylines. An unlisted agent reads `other`. A byline has a colour in `deck/ui/deck.css:29,516`
  and is pinned by `deck/test/author.test.mjs:30`.
- `pilot deck --scratch [--seed-run]` (`bin/pilot.mjs:350`, `deck/scratch.mjs:72`) starts a deck under a temp dir, seeded
  only with a run record. `packBundle`/`unpackBundle` (`deck/store-bundle.mjs:65,166`) are the export's checked format.
- The crew roster is pinned in `scripts/test/pilot-agents.test.mjs:29` (CREW), `crew-voice.test.mjs:18`,
  `cd-shape-wording.test.mjs:13` and `fixtures/init-enabled.json:116`, with a diagram in `README.md:153`.
- ADR 0180: no test asserts a phrase in prose, so prose behaviours here are `read` or `run`.
- Base CI is red before this run: `deck/test/launch.test.mjs:159` "pilot deck prints the open line, not the secret"
  (run 46385898537, ubuntu: 5692 pass, 1 fail). Not designed around.

**Sources** (checked 2026-11-30 by a research brief; "headings" means the table of contents was read, not the text)

| Rule it grounds | Source | Status |
| --- | --- | --- |
| Reproduce first; reproduce the environment | Zeller, *Why Programs Fail*, 2nd ed., Morgan Kaufmann 2009, ch. 4 §4.1-4.2 (whyprogramsfail.com/toc.php); Agans, *Debugging: The 9 Indispensable Rules*, AMACOM 2002, rule 2 "Make It Fail" | verified (headings; Agans via secondary lists) |
| Look, don't guess; measure before judging what is critical | Agans rule 3 "Quit Thinking and Look"; Knuth, "Structured Programming with go to Statements", *ACM Computing Surveys* 6(4), 1974 ("their intuitive guesses fail") | verified |
| Scientific method and a logbook | Zeller 2009 ch. 6 §6.2-6.3, §6.5 "Keeping a Logbook"; *The Debugging Book*, "Introduction to Debugging" (debuggingbook.org); Agans rule 6 "Keep an Audit Trail" | verified (headings + free text) |
| Several hypotheses at once | Chamberlin, "The Method of Multiple Working Hypotheses", *Science* 15 (1890), repr. *Science* 148 (1965) | verified |
| Change one thing at a time; divide and conquer | Agans rules 5 and 4 | verified (secondary) |
| Minimise the failing input | Zeller & Hildebrandt, "Simplifying and Isolating Failure-Inducing Input", *IEEE TSE* 28(2), 2002; Zeller 2009 App. A.1 | verified (via Debugging Book) |
| A cause is the difference whose change makes the failure go away | Zeller 2009 ch. 12 §12.1 "Causes and Alternate Worlds", §12.2 "Verifying Causes" | partly: headings fit, text unread |
| Verify the fix removed the failure | Agans rule 9 "If You Didn't Fix It, It Ain't Fixed"; Zeller 2009 ch. 15 §15.3-15.4 | partly for Zeller |
| Regression test red, then green | Beck, *Test-Driven Development: By Example*, Addison-Wesley 2002 (red/green) | partly: red/green, not regression per se |
| Perf: no streetlight, no random change; a baseline before a change; USE | Gregg, *Systems Performance*, 2nd ed., Addison-Wesley 2020, ch. 2 §2.5.1, §2.5.9; brendangregg.com/methodology.html | partly: §2.5.2-2.5.3 numbers unconfirmed |
| Perf: repeat runs, report spread, not one number | Georges, Buytaert, Eeckhout, "Statistically Rigorous Java Performance Evaluation", OOPSLA 2007 | verified |
| Perf: the environment biases a measurement | Mytkowicz, Diwan, Hauswirth, Sweeney, "Producing Wrong Data Without Doing Anything Obviously Wrong!", ASPLOS 2009 | verified |

S2 reads the `partly` rows' text where it can. A rule whose source stays `partly` cites the section and says
`(headings)`. A rule with no source does not go in the skill.

**Seams** (deepening pass: every module survives the deletion test; no fold slice)

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| `diagnosing-bugs` skill | its step headings: Reproduce, Measure, Cause, Propose \| Fix, Before and after; the logbook's entry fields | nothing new; Pocock's phases renamed into the cited steps | prose, loaded by 5 agents |
| `pilot-debugger` agent | brief in (symptom, repository, logbook path, scratchpad); out: 1 proposal id or a no-cause message to `main` | the hunt | prose agent |
| `startScratch` | `startScratch({ port, seedRun, seedStore }) -> { url, pid, dir, open }` | unpacking a bundle into the scratch dir before launch | local-substitutable (fs, child process) |
| `authorKind` | `authorKind(type) -> AUTHOR_KINDS member` | `debugger` added | in-process |

## 4. Ubiquitous language

- **Hunt**: the debugger's run from symptom to measured cause; it ends in a proposal or a no-cause message.
- **Loop**: the one command that goes red on the user's symptom (the skill's existing term).
- **Measured cause**: a counterfactual experiment, the one change that turns the loop green or moves the timing past the bar.
- **Logbook**: the hunt's ordered, timestamped record of commands, outputs, hypotheses and experiments.
- **Before / after**: the loop's verdict or median timing before and after the fix. The proposal holds the before, the ticket the after.

## 5. Locked decisions

- **L1 The method stays in `diagnosing-bugs`, adapted in place** *(pending A1)*. Every loader keeps working, and the
  `adapted` line and ledger row grow. Rejected: a new pilot-own skill, which re-points 4 agents and leaves two bug paths.
- **L2 `pilot-debugger` is a crew agent on Opus** that preloads the skill in `skills:`, because every spawn is a hunt
  (ADR 0175 L6 kept it on demand for fixers, since most of their spawns are not). Tools: Read, Grep, Glob, Bash,
  PowerShell, Edit, Write, SendMessage, ToolSearch, `deck_post`, `deck_reply`. It spawns nothing. Rejected: Sonnet,
  because a wrong cause costs a whole run.
- **L3 The fix and the after belong to the ticket's run**: the debugger fixes nothing. Its proposal's spec lines carry the
  after bar. This resolves draft lines 1 and 5 against 6.
- **L4 The experiment edits happen only in a scratch worktree**: `pilot worktrees add --run debug-<stamp> --detach
  <scratchpad>/debug-<stamp> <sha>`, removed with `pilot worktrees remove`, as the auditor does. Rejected: no
  experiment at all, which leaves the cause a correlation and not a measurement (Zeller ch. 12).
- **L5 The proposal is the pilot's after posting**: it reaches `ownerOf` as the pilot, with no new owner kind. On Yes the
  pilot posts the ticket per ticket-making. Rejected: an auditor-style owner wait, which needs deck code in
  `OWNER_KINDS` and `pilot wait --as` and holds an agent slot while the user is away.
- **L6 The logbook is a file at the path the brief names** (the pilot's scratchpad). Its text goes into the ticket body
  on Yes, and the proposal body (1200 chars at most) names its path. Rejected: a `report` deck item, which adds a
  second thread to close.
- **L7 `--seed-store <bundle>` reuses `unpackBundle`'s checks** and writes only into the scratch dir. It never reads the
  live store, because the bundle comes from the user's own `pilot store export`.
- **L8 Prose is pinned structurally only** (ADR 0180): roster arrays, frontmatter and grants, never phrases.
- **L9 Grilling depth: forks** *(assumed)*. The deck took the default after 20 min with no answer, so the user never
  pressed it. Only real forks went to the user as questions (A1); every other branch is decided here with its
  tradeoff. Rejected: a full grilling of every branch.

## 6. Assumed decisions

- **A1 Skill + agent split, skill adapted in place** (deck `itm_b0b03647003f`). Default: skill + debugger agent. Cost: the
  vendored skill drifts from upstream. Rejected: agent only, skill only, a new skill.
  Deck (2026-11-30): "Assumed: Skill + agent (default) (no answer 20 min)". The deck took the default, not the user's
  press, so A1 stays assumed for the verdict, and L1 stands on it.
  Verdict: stands — matches the user's own lean on the ticket thread (debugging agent ending in a ticket proposal); no queued ticket touches skills/diagnosing-bugs

## 7. Out of scope

- A CI-log reader or a host poller (ADR 0175 L11; the user rejected host-centred designs).
- The debugger fixing, branching or pushing anything.
- Changing when fixers load the skill (ADR 0175 L6/L7 stand).
- The base's red `launch.test.mjs:159`.

## 8. Slices

Width 3; longest stem 2

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | A seeded bug reported to the pilot ends in a debugger's proposal | 1, 6, 7, 8 | `agents/pilot-debugger.md` (new), `agents/pilot.md`, `deck/items.mjs`, `deck/ui/deck.css`, `deck/test/author.test.mjs`, `scripts/test/pilot-agents.test.mjs`, `scripts/test/crew-voice.test.mjs`, `scripts/test/cd-shape-wording.test.mjs`, `scripts/test/fixtures/init-enabled.json`, `README.md`, `GLOSSARY.md`, `fixtures/debug-repo/` (new: bug, `PLANTED.md`) | – | typescript, security | [S1](slices/S1.md) |
| S2 | The skill's every rule cites its source, and a cause is measured | 2, 3, 5 | `skills/diagnosing-bugs/SKILL.md`, `vendor/methodology.md` | – | typescript, security | [S2](slices/S2.md) |
| S3 | A scratch deck seeded from a store export | 4 | `deck/scratch.mjs`, `bin/pilot.mjs`, `deck/test/scratch-seed.test.mjs` | – | typescript, security | [S3](slices/S3.md) |
| S4 | A seeded slowness and a non-reproducible symptom, and the ADR | 4, 7, 8 | `fixtures/debug-repo/` (slow path, flaky symptom, `PLANTED.md` lines), `docs/adr/NNNN-debugging-workflow.md` (new), `docs/adr/README.md` | S1 (`fixtures/debug-repo/PLANTED.md`) | typescript | [S4](slices/S4.md) |

red team: S2's skill names S3's `--seed-store` flag and S1's agent names S2's step headings, so each would half-build
a seam if the names drifted. Both names are fixed here (§3 Seams, L7), and each slice names the other's by reference.
S1 and S4 both wrote `PLANTED.md`, so S4 now comes after S1. Also attacked: whether S1 hits 400 lines (the agent file
is about 120, the tests and roster about 60, the fixture about 80), and whether a `skills:` preload breaks the
`fieldOf(... 'skills')` pins (they name only QA and the implementer). Nothing else found.

## 9. Acceptance evidence

In the order a user meets it, on a scratch deck with `fixtures/debug-repo` copied to a scratch clone:
1. The user reports the seeded bug in the chat. The pilot spawns the debugger and opens no fixture source (spec 1).
2. The proposal appears with byline `debugger`: cause, the red loop command, the experiment's diff, fix and estimate (spec 3, 5, 6).
3. The logbook shows measurement before experiment, the hypotheses ranked, and every rule's citation in the skill (spec 2, 3).
4. The seeded slowness gives a proposal with 10 or more timings from a `--seed-store` scratch deck, and the live store's sha256 is unchanged (spec 4).
5. The non-reproducible symptom gives no proposal and one message naming what was tried (spec 7).
6. `git status` and the branch list of the clone are unchanged after all three hunts (spec 6).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | `slice/debugging-workflow-s1` | – | – | – | 1, 6, 7, 8 |
| S2 | planned | `slice/debugging-workflow-s2` | – | – | – | 2, 3, 5 |
| S3 | planned | `slice/debugging-workflow-s3` | – | – | – | 4 |
| S4 | planned | `slice/debugging-workflow-s4` | – | – | S1 | 4, 7, 8 |
| feature | planned | `feat/debugging-workflow` | – | – | S1-S4 | 1-8 |
