---
status: proposed
date: 2026-12-26
tags: [git, landing, adr]
supersedes: []
superseded_by: []
paths: [scripts/own-edits.mjs, scripts/sync.mjs, scripts/adr-allocate.mjs, scripts/land-adr.mjs, scripts/limited-run.mjs, deck/landing.mjs, docs/design/landing-fixes/architecture.md]
---
# Pilot's own edits to a landing come after its tests

We decided that whatever pilot itself changes in a landing, the ADR number above all, is changed once the merge's suite
is green, in a clean worktree at the tested commit, and is checked before the push. This amends the allocation rule of
ADR 0167, kept by its successor ADR 0200, which numbered the merge before the suite: a landing that stopped in its tests
left the number in the kept folder, another feature took the same number, and the retry landed a duplicate or was
renumbered by hand. A kept folder now never holds a number, so a retry takes the next free one with nothing to undo.
What lands is the tested commit plus pilot's own edits: a file the suite committed, changed or left in its folder is
neither pushed nor counted. Before the push, the generated ADR index, the front matter and the glossary are read on the
edited tree, and a problem the tested commit did not have refuses the landing by name. The number is one past the
highest on the tested merge's first parent; when the pilot branch has moved, git refuses the push and the landing
merges, tests and numbers again. We rejected renumbering a taken number, because a citation of it in a merged file may
be the other feature's, and `git reset --hard` in the tested folder, which leaves the untracked files that the
numbering and the index read.

Each test run of a landing has its own 30 minutes, and waiting for a turn is free. This amends ADR 0111, whose 30
minutes covered the whole landing and stopped one that needed two full runs. A runner process keeps the clock and stops
the run's whole process tree, and the landing names the run. The clock is one file's last touch, which survives a deck
restart; the deck stops a landing only after 30 minutes with no test running and no wait. We rejected `spawnSync`'s own
timeout, which left every process under the shell running, and one longer limit for the whole landing. We accept that the
stop on Windows follows parent pids alone, so a process whose dead parent's pid was given to one of the run's is stopped too.

A landing is started detached on Windows too, because Node ends any other child there with its parent, so a restarted
deck found nothing to adopt. Only the landing is: no deck adopts its other children. Land then has no console, and each
child it starts is hidden by its own `windowsHide` (ADR 0155). A landing whose deck is not started again is followed by
nobody, as it already was on macOS and Linux; only its test runs keep their limit. So is one the next deck cannot prove
its own: its pid was never stored, or the process list or the store could not be read. It then reads interrupted, or
running when the store was unreadable, while it runs on.

**Consequences**: the commit that lands differs from the tested one by pilot's own edits, and a landing that numbers an
ADR checks out a second worktree.
