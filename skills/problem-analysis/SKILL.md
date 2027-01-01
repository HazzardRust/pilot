---
name: problem-analysis
description: Take a deep problem, a deviation from expected behaviour whose cause is unknown and that the user wants solved (a bug, a slowness, a recurring failure, a process that keeps going wrong), from appraisal through a specification, confirmed causes and a decided fix to a self-right or a case. Use when a deviation with an unknown cause needs solving; not for fact lookups, new features, fixes whose cause is already known, or a repository health sweep.
metadata:
  origin: hazzard
  aimed-at: Opus
  tags: [problem, debugging, kepner-tregoe, causes, proposal]
---

# Problem analysis

A problem is specified before anyone guesses at it, a cause is confirmed by experiment before
anyone proposes a fix for it, and the fix is decided over alternatives before it is handed
on. The steps run in the order of their headings below. Every rule names its source in
brackets, and each source is a line of `## Sources`; `(pilot)` marks a bound of this package's
own, which no method source grounds.

## Scope

- **In**: a deviation from expected behaviour whose cause is unknown and that the user wants
  solved: a bug, a slowness, a recurring failure, a process that keeps going wrong (KT).
- **In**: a check of finished work, which reports no deviation but looks for one: from what the named
  tickets changed, as an on-call engineer starts from the last deploys, run and read what those changes
  could have broken. One found is a concern like any other. None found ends the method there: `clean:`
  and what was looked at, in a line (pilot).
- **Out**: anything that is not a deviation with an unknown cause, each to its owner (KT): a
  fact lookup goes to the explorer; a new feature with no deviation goes to grilling and the
  architect; a fix whose cause is known is a decision, not a problem, and goes straight to a
  ticket; a repository health sweep goes to the auditor.
- **Out**: the fix itself. Implementing and validating it is the self-right's or the ticket's run,
  so this method stops at the handover (KT, which separates problem analysis from carrying out the decision).

## Logbook

- Keep the logbook as a file at the path your brief names, written as you go, never
  reconstructed afterwards (Zeller 2009 ch. 6 §6.5; Agans rule 6).
- Each entry's stamp is the clock's UTC time when it is written, read from the clock
  (`date -u +%H:%M:%SZ`), the entries in write order, never rounded, dated ahead or dated back
  (pilot).
- One entry per line: `<ISO time> · <step> · <command or change> · <output or verdict>`. The
  output is quoted as it came back, not summarised (Agans rule 6; Agans rule 3).
- A value that looks like a key, token or password is written `<redacted>` and the entry says
  so; no credential reaches the logbook or a ticket body (pilot).
- Each hypothesis, its prediction and the experiment's outcome are entries of their own, so the
  order of reasoning can be read back (Zeller 2009 ch. 6 §6.2-6.3; The Debugging Book).
- The first entry is the opening snapshot of `## Cleanup` and the last is the closing one
  (Agans rule 6).

## Appraise

- List the concerns the report holds, and separate any that can be solved apart into concerns
  of their own (KT situation appraisal).
- Give each concern a priority by its current impact, its future impact if left, and how soon it
  grows; work the highest first (KT situation appraisal).
- A concern whose cause turns out to be known leaves this method for a ticket; one with no
  deviation leaves it as out of scope (KT).

## Specify

- Before any cause is named, write the specification for each concern as an IS / IS NOT table
  over four dimensions: what, where, when, extent (KT problem analysis).

  | Dimension | IS | IS NOT, though it could be | Distinction |
  | --- | --- | --- | --- |
  | What: the object and the deviation | | | |
  | Where: the place, file, machine or step | | | |
  | When: first seen, how often, at which point | | | |
  | Extent: how many, how large, trending | | | |

- Each IS cell is an observation you ran or read, with its logbook entry; a cell you could not
  observe says `unknown`, never a guess (Agans rule 3; KT).
- An IS NOT is the closest thing that could have the deviation and does not, since the
  contrast is what later rules causes out (KT).

## Distinctions and changes

- For each IS / IS NOT pair, write what is distinctive about the IS side, then what changed in
  or around each distinction and when (KT).
- Read the history for changes: `git log` over the paths in the IS column and the period in
  the When row (KT; Zeller 2009 ch. 12 §12.1-12.2).
- Where a known good and a known bad version exist, split the history between them,
  `git bisect` when the loop is scripted, halving until one change is left (Agans rule 4).
  Bisect and any checkout run only in a worktree you made; `git log` reads anywhere (pilot).
- Where the failing input is large, minimise it to the smallest that still fails before you
  reason about it (Zeller & Hildebrandt 2002; Zeller 2009 App. A.1).

## Causes

- Name at least 3 possible causes, each drawn from a distinction or a change, and keep them all
  open together rather than chasing the first (Chamberlin 1890).
- Test each cause against the specification: it must explain every IS and every IS NOT row.
  Write a row per cause naming the rows it fails to explain or the assumption it needs to
  explain them (KT).
- Rank the survivors: the most probable explains IS and IS NOT with the fewest and most
  reasonable assumptions (KT; Chamberlin 1890).
- Where every cause fails the specification, the specification is wrong or incomplete: go back
  to `## Specify`, not forward with the least bad (KT; Agans rule 3).
- After going back, name fresh causes from the new distinctions. If every cause fails the
  specification a second time, the concern ends with no cause (see `## Confirm`), not a third
  pass; its message lists each cause with the IS / IS NOT rows it fails to explain (pilot).

## Confirm

- A cause is confirmed only by an experiment: the change of that one difference that removes
  the deviation, and its revert that brings it back (Zeller 2009 ch. 12 §12.1-12.2).
- One experiment per cause, ranked order, with the prediction written in the logbook before it
  runs (Zeller 2009 ch. 6 §6.2-6.3).
- Change one thing per experiment, and back out a change that did not move the outcome before
  the next (Agans rule 5).
- Run every experiment in a worktree (`pilot worktrees add --run analysis-<stamp>`) or a temp
  dir you made for it, named in the logbook so `## Cleanup` can remove it (pilot; Agans rule 6).
- A bug or a slowness: load `diagnosing-bugs` with the Skill tool and run its `Reproduce` or
  its `Measure` as the experiment's loop; its rules are not repeated here (Zeller 2009 ch. 12).
- Any other deviation: reproduce it in a copy of its environment before the change, then run
  the change in that copy (Zeller 2009 ch. 4 §4.1-4.2; Agans rule 2). Where the environment
  cannot be copied, only read it, and send the case to your addressee (pilot).
- The before value of a confirmed cause is the loop's verdict or measurement with the cause
  present; record it, quoted, with the experiment's diff (Agans rule 9).
- A concern with no confirmed cause stops here: its ranked causes and what was tried go to
  your addressee, and it goes on neither route of `## Propose` (KT, which acts only on a verified true cause;
  Agans rule 3).
- Only when a concern ends with no confirmed cause after the normal steps (a second failed pass
  through `## Causes`, or this no-cause end), the `no cause:` message also carries a strategies
  table: at least 3 ways to go on finding the cause (for example instrument and wait for the
  next occurrence, a stress loop that raises the failure rate, record and replay, bisect over a
  longer history, minimise the input, a statistical run for a 1-in-10000 failure), one row each,
  columns in this order: strategy; likelihood it works; what it finds if it works; cost to run,
  time first, then tokens, machine. Rank by return, likelihood times what it finds over that
  cost, best first. A concern whose cause is confirmed gets none, and it is never a first step.
  You post no ticket for them; the addressee offers them in that order, the next only when the
  one before ended without a cause (pilot).

## Decide

- For each confirmed cause, write the MUSTs a fix has to meet, each a yes or no, and the WANTs
  it should meet, each with a weight (KT decision analysis).
- Name at least 2 candidate fixes per cause, each labelled `trim` (the same design doing less),
  `repair` (a fault in it corrected) or `redesign` (something else holds or does the work: the
  data's shape, who owns it or the path it takes). Doing less of the same is a trim, whatever it
  saves (pilot).
- A candidate that fails a MUST is rejected and shown with the MUST it fails; the rest are scored
  against the WANTs (KT decision analysis).
- Each cause gets at least 1 redesign that meets the MUSTs, scored but not tried, or `Redesign:
  none fits, <shape looked at> fails: <fact>`. The step's reply on the state thread gives each
  candidate's label and score, and that line where it stands (pilot).
- Write the chosen fix and each rejected one with why. Then write the chosen fix's risks: what
  could go wrong if it is adopted (KT decision analysis).
- Estimate the chosen fix from the experiment's diff: the lines it adds and removes and the files
  it touches outside tests, the lines in test files, and each path it touches (pilot).

## Potential problems

- For each chosen fix, name at least one risk and the trigger that would set it off, and
  the action that prevents it or the action ready if it happens (KT potential problem analysis).
- The fix carries the after bar: the before's command green, or its measurement past a
  stated bar; its fixer builds it red then green with `diagnosing-bugs` (Agans rule 9; Beck
  2002).

## Propose

- The chosen fix goes on by one or both of two routes, and neither is a ticket or a question to the user.
  Weigh `## Decide`'s estimate against the bar your agent file states, the chosen fixes of every
  confirmed cause counted together as one (pilot):
  - **Inside it**: a self-right, which an agent fixes and the deck lands. Write the problem file
    and start it as your agent file says. That ends the analysis, but for a `trim` where any
    redesign meets the MUSTs: the self-right lands the trim, and the case goes on as well.
  - **Past it**: a case, which another analyst widens past the fix. Your addressee gets `case:`
    with the state thread, the logbook's path, the confirmed causes and the estimate.
- An estimate you cannot make from the experiment's diff is past the bar, so an untried redesign
  always is (pilot).
- Neither route takes a cause with no `## Confirm` entry, its experiment diff and its before value
  in the logbook; a ranked guess is never handed on as a cause (Zeller 2009 ch. 12; Agans rule 3).
- Both carry, for each cause, an IS / IS NOT summary, the experiment's diff, the chosen fix, the
  rejected fixes, a risk with its trigger, the before value with the commit it was taken on, the
  after the experiment gave and the after bar (KT; Agans rule 9).

## Cleanup

- Open and close the logbook with the same snapshot, each command and its output quoted
  (Agans rule 6):
  - `git worktree list`
  - `git branch -a`
  - `git stash list`
  - `git -C <shared checkout> status --porcelain`
  - `pilot ps`
- Before the closing snapshot, remove everything you made, each by the name or id the logbook
  gave it: a worktree with `pilot worktrees remove`, a temp dir by its path, a process by its
  PID; never by a name or a pattern such as `pkill -f` (pilot).
- The closing snapshot must match the opening one line for line; a difference is named in the
  report with why it stays, and 0 of the temp dirs you named are left (Agans rule 6).
- Freedom stops at what you made: never the shared checkout, another session's tree, a remote
  or the live deck store, so no push, and no stash, reset or checkout outside your own trees
  (pilot).

## Sources

- **KT**: Kepner-Tregoe, "The Kepner-Tregoe Method", kepner-tregoe.com, read 2026-11-30; Kepner
  and Tregoe, *The New Rational Manager*, Princeton Research Press 1981, ch. 2.
- **Zeller 2009**: Zeller, *Why Programs Fail*, 2nd ed., Morgan Kaufmann 2009: ch. 4 §4.1-4.2
  (reproduce), ch. 6 §6.2-6.3 and §6.5 (the scientific method, the logbook), ch. 12
  §12.1-12.2 (a cause is a difference), App. A.1 (minimising).
- **The Debugging Book**: Zeller, *The Debugging Book*, "Introduction to Debugging".
- **Zeller & Hildebrandt 2002**: Zeller and Hildebrandt, "Simplifying and Isolating
  Failure-Inducing Input", *IEEE TSE* 28(2), 2002.
- **Agans**: Agans, *Debugging: The 9 Indispensable Rules*, AMACOM 2002: rule 2 (make it fail),
  3 (quit thinking and look), 4 (divide and conquer), 5 (change one thing at a time), 6 (keep an
  audit trail), 9 (if you didn't fix it, it ain't fixed).
- **Chamberlin 1890**: Chamberlin, "The Method of Multiple Working Hypotheses", *Science* 15
  (1890), repr. *Science* 148 (1965).
- **Beck 2002**: Beck, *Test-Driven Development: By Example*, Addison-Wesley 2002.
