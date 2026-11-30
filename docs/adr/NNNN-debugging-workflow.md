---
status: proposed
date: 2026-12-01
tags: [problem-analysis, debugging, agents, skills, deck, scratch, kepner-tregoe]
supersedes: []
superseded_by: []
paths: [agents/pilot-problem-analyst.md, skills/problem-analysis/SKILL.md, skills/diagnosing-bugs/SKILL.md, deck/items.mjs, deck/store-items.mjs, deck/scratch.mjs, bin/pilot.mjs, fixtures/debug-repo/PLANTED.md, docs/design/debugging-workflow/architecture.md]
---
# A deep problem goes to a problem analyst, which proves its causes before it proposes one ticket per cause

We decided that a deviation whose cause is unknown goes to `pilot:pilot-problem-analyst`, an Opus crew agent that specifies it IS/IS NOT, confirms each cause by experiment, measures a slowness on a copy, and ends in one proposal with a row per confirmed cause, which it owns and turns into tickets on Yes; the fix and its after belong to the ticket's run.

## Context

The pilot had no problem workflow: a problem was hunted ad hoc in its own context, and a plausible cause was fixed before anyone measured it. `diagnosing-bugs` was Pocock's vendored skill with six phases, one line on performance and no citations (ADR 0175, ADR 0180 L3). The user asked for "problem analysis" by the literature, pointed at Kepner-Tregoe, and asked for an analyst with complete freedom that cleans up after itself and proposes tickets. The nearest existing shape was the auditor, which measures in a detached worktree and ends in deck items.

## Decision

- **L1** Two skills: `problem-analysis` is new and pilot-own, the general method (appraise, specify IS/IS NOT, distinctions and changes, causes tested against the specification, confirm, decide over MUSTs and WANTs, potential problems, propose); `diagnosing-bugs` is adapted in place as its bug and slowness case. Fixers keep loading `diagnosing-bugs` alone. Every rule in both cites its source.
- **L2** `pilot-problem-analyst` is a crew agent on Opus. It preloads `problem-analysis` and loads `diagnosing-bugs` on demand. Its children are `Explore`, `pilot:pilot-explorer`, `pilot:code-explorer` and `pilot:docs-lookup`, at most 3 at once, none of which spawns.
- **L3** The fix and the after belong to the ticket's run. The analyst fixes nothing on any branch; its rows carry the before and name the after bar.
- **L4** Freedom bounded by cleanup: the analyst may do anything locally in worktrees (`pilot worktrees add --run analysis-<stamp>`) and temp dirs it creates, and removes them. Identical opening and closing snapshots in the logbook evidence the cleanup. It never touches the shared checkout, another session's tree, a remote, or the live deck store.
- **L5** The analyst owns what it posts: `problem-analyst` is in `OWNER_KINDS` and `AUTHOR_KINDS` (`deck/items.mjs`), it waits on its own threads, and on Yes it posts the tickets itself, as the auditor does.
- **L6** The logbook is a file at the brief's path, and its text goes into each ticket body on Yes.
- **L7** `pilot deck --scratch --seed-store <bundle>` reuses `unpackBundle`'s checks and writes only into the scratch dir, so a slowness of the deck is measured on a copy of the store.
- **L8** Prose is pinned structurally only (ADR 0180).
- **L9** Grilling depth is forks *(assumed: the deck took the default)*.
- **L10** One analyst per deck, enforced in `postItem` (`deck/store-items.mjs`): a second open state thread from a problem analyst is refused, naming the open one.
- **L11** A state thread left open is the pilot's to close: on the analyst's completion notice the pilot takes it and resolves it `abandoned: <why>`.

## Assumed decisions and their verdicts

- **A1** Skill plus agent, the skill adapted in place. Verdict: stands; its agent half is L2, and its skill half is superseded by A3.
- **A2** One problem, several tickets: one proposal with a row per confirmed concern. Verdict: stands, settled by the user's words, "it can be arbitrary because we are able to merge tickets later".
- **A3** A new `problem-analysis` skill with `diagnosing-bugs` as its bug case. Verdict: stands, settled by the user's press.
- **A4** The state thread is a `report` from the analyst, with step milestones as replies. Verdict: stands, settled by the user's press.
- The revised spec stands *assumed*: the deck's 20-minute default settled it, not a press.

## Rejected

- Sonnet for the analyst: a wrong cause costs a whole run.
- Folding Kepner-Tregoe into `diagnosing-bugs`: one skill for two jobs, loaded by fixers who need only the bug case.
- A read-only analyst, against the user's ask for freedom; an unbounded one, since a push reaches a shared remote.
- The pilot owning the analyst's threads: the analyst grills and hands off mid-analysis.
- A `report` item for the logbook, and a new `analysis` item kind, which touches five renderers.
- The one-analyst rule as prose in `pilot.md` alone, which enforces nothing; and a limit per repository.
- Deck liveness code to close an abandoned thread: the pilot always gets the completion notice.

## Consequences

- `fixtures/debug-repo` seeds a bug, a slowness, a non-reproducible symptom and a two-concern problem, one line each in `PLANTED.md`; an analyst's copy leaves `PLANTED.md` out. Its specs live in `spec/`, since the package's test glob matches `**/test/*`.
- A concern with no confirmed cause gets no row; its ranked hypotheses and what was tried go to `main`.
- Two skills must stay consistent: `problem-analysis` defers reproduce and measure to `diagnosing-bugs`.
- Whether a real problem reads like the seeds is shown only by QA's walkthrough on the user's own case.
