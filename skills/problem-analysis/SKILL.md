---
name: problem-analysis
description: Take a deviation from expected behaviour whose cause is unknown (a bug, a slowness, a recurring failure) to a confirmed cause and a decided fix. Use when the user wants such a problem solved; not for fact lookups, new features, fixes whose cause is already known, or a repository health sweep.
metadata:
  origin: hazzard
---

# Problem analysis

**The goal:** a cause proved by experiment, and the fix that follows from it, handed on. A guess is never handed on as a
cause. The method is Kepner-Tregoe's.

## Scope

In: a deviation whose cause is unknown. Out, each to its owner: a fact lookup (the explorer), a new feature (grilling and the
architect), a known cause (a ticket), a repository health sweep (the auditor), and building the fix.

## Logbook

Kept at the path your brief names, as you go, one line per entry:
`<ISO time> · <step> · <command or change> · <output or verdict>`, the time read from the clock, the output quoted. A
prediction is logged before its experiment runs. A value that looks like a key, token or password is written `<redacted>`,
here and in anything you hand on.

## Appraise

Separate the concerns the report holds, and work the one that hurts most first.

## Specify

Before naming any cause, write what is observed, per concern. A cell you could not observe says `unknown`.

| Dimension | IS | IS NOT, though it could be | Distinction |
| --- | --- | --- | --- |
| What: the object and the deviation | | | |
| Where: the place, file, machine or step | | | |
| When: first seen, how often, at which point | | | |
| Extent: how many, how large, trending | | | |

## Distinctions and changes

Find what is different about each IS, and what changed around it and when.

## Causes

Hold at least 3 possible causes open together. Test each against every IS and IS NOT, and rank first the one that needs the
fewest assumptions. Where every cause fails, the specification is wrong: go back to it once. If all fail a second time, the
concern ends with no cause, its message listing the IS / IS NOT rows each cause fails to explain.

## Confirm

**A cause is confirmed only when changing that one thing removes the deviation and reverting it brings it back**, one
change per experiment, in a worktree (`pilot worktrees add --run analysis-<stamp>`) or a temp dir you made. Record the
experiment's diff and the before value, quoted. For a bug or a slowness, `diagnosing-bugs`'s `Reproduce` or `Measure` is the loop.
An environment that cannot be copied is only read, and the case goes to your addressee.

Only when a concern ends with no confirmed cause after the normal steps, the `no cause:` message carries what was tried and
a strategies table: at least 3 ways to go on finding the cause. Columns: strategy; likelihood it works; what it finds if it
works; cost to run, time first, then tokens, machine. Rank by return, likelihood times what it finds over that cost, best
first. You post no ticket for them.

## Decide

Weigh at least 2 fixes against what a fix must do and what it should do. Write the chosen one, each rejected one with why,
and an estimate from the experiment's diff: lines and files outside tests, lines in test files, and each path touched.

## Potential problems

Name at least one risk of the chosen fix, the sign that it is happening and what to do then. State the **after bar**: the
before's command green, or its measurement past a stated number.

## Propose

Neither route is a ticket or a question to the user. Weigh the estimates of all chosen fixes together against the bar in your
agent file; one you cannot estimate is past it.

- **Inside it**: a self-right, started as your agent file says.
- **Past it**: a case. Your addressee gets `case:` with the state thread, the logbook's path, the causes and the estimate.

Both carry, for each cause, an IS / IS NOT summary, the experiment's diff, the chosen and rejected fixes, a risk with its sign,
the before value and the after bar.

## Cleanup

The logbook's first and last entries are the same snapshot, each output quoted: `git worktree list`, `git branch -a`,
`git stash list`, `git -C <shared checkout> status --porcelain`, `pilot ps`. Before the last one, remove everything you made by its
logged name, path or PID, never by a pattern, and a worktree with `pilot worktrees remove`. Report any line that differs.

Touch only what you made: never the shared checkout, another session's tree, a remote or the live deck store.
