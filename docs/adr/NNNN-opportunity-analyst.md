---
status: proposed
date: 2026-12-02
tags: [opportunity-analysis, problem-analysis, agents, skills, deck, kepner-tregoe]
supersedes: []
superseded_by: []
paths: [agents/pilot-opportunity-analyst.md, skills/opportunity-analysis/SKILL.md, agents/pilot-problem-analyst.md, skills/problem-analysis/SKILL.md, agents/pilot.md, deck/items.mjs, fixtures/debug-repo/src/stock.js, fixtures/debug-repo/PLANTED.md, docs/design/opportunity-analyst/architecture.md]
---
# A confirmed cause over the small-fix bar goes to an opportunity analyst, which widens it into one ranked proposal

We decided that once a problem analysis has confirmed a cause and its fix is over the small-fix bar, the problem analyst hands the case over instead of proposing, and `pilot:pilot-opportunity-analyst`, an Opus crew agent preloading the new `opportunity-analysis` skill, designs several fixes, prices going further, searches for the same weakness elsewhere and roots extensions in the cause, ending in one proposal the user says Yes or Change to.

## Context

The deck's slowness sat unfixed for a long time as gains nobody went looking for. The problem analyst (ADR 0237) ends in one proposal with a row per confirmed cause, so whatever the cause also opens, a better fix, a step further, a sibling of the weakness, an extension, is found only by accident. The user asked for opportunity analysis to follow every problem analysis whose fix is not miniature, built the way the problem analyst was, from Kepner-Tregoe's potential opportunity analysis and other sources, and for ticket proposals to stop being the problem analyst's job unless the fix is small. ADR 0237's design had left potential opportunity analysis out as "not a problem".

## Decision

- **L1** A new crew agent and a new skill, as ADR 0237 L1-L2 made the problem analyst: `pilot-opportunity-analyst` on Opus preloads `opportunity-analysis`, beside `problem-analysis`, every rule cited; the logbook and cleanup rules stay in `problem-analysis`, named, not copied.
- **L2** The pilot spawns it on `handover:`. The problem analyst cannot: nesting stops two levels below main and its children are read-only.
- **L3** The problem analyst decides the bar from its own `## Decide` estimate and logbook times and puts the numbers in `handover: <state thread> · logbook <path> · causes <n> · bar <slices>, <minutes>, <passes>`; the pilot checks them against the logbook.
- **L4** Freedom bounded by cleanup, ADR 0237 L4 reused: it builds and measures in worktrees (`pilot worktrees add --run opportunity-<stamp>`) and temp dirs it makes, and removes them.
- **L5** One proposal per case: ticket-making's table plus Kind (`fix`, `further`, `latent`, `extension`) and Rooted-in columns, ranked by value over cost, Yes / Change, where Change takes "only rows 1, 3".
- **L6** A new owner and author kind `opportunity-analyst` (`deck/items.mjs`), so it waits on and owns its threads and tickets, as ADR 0237 L5. Its state thread is not limited to one per deck: analyses are one at a time, so cases arrive one at a time.
- **L7** Its children are `Explore`, `pilot:pilot-explorer`, `pilot:code-explorer` and `pilot:docs-lookup`, at most 3 at once, none spawning; the orchestration budget gains a line.
- **L8** Prose is pinned structurally only (ADR 0180): frontmatter, headings, roster lists; behaviours on prose are shown by a read or a run.
- **L9** No opportunity is no failure: a case where nothing past the fix holds up returns `no opportunity:` and the fix row alone is proposed.
- **L10** Grilling depth is forks *(assumed: the deck's 20-minute default closed the question, not the user's press)*.

## Assumed decisions and their verdicts

- **A1** The small-fix bar. Default: hand over when the chosen fixes total over 3 slices, or the logbook spans over 60 minutes, or a second pass through Causes ran. The user typed "3 slices, 15 mins". Verdict: stands, the bar locked at over 3 slices, or a logbook span over 30 minutes, or a second Causes pass; at 30 minutes it runs after most analyses.
- **A2** How far it goes unasked. Default: proposals only, the rows typed and rooted so a later loop can chain from them. Verdict: stands, settled by the user's press of "Proposals only".
- **A3** QA's environment. Default: a scratch deck, the seeds with a new sibling slowness (`fixtures/debug-repo/src/stock.js`, the `latent` line of `PLANTED.md`), and this repository's real deck-press analysis widened for performance gains. Verdict: stands, the user's typed answer matches the default.
- The spec stands *assumed* as a whole: the pilot accepted it, not the user's press.

## Rejected

- A widening step inside `problem-analysis`: one Opus agent hunts and widens in one context, and the user's split is lost.
- The problem analyst posting a stub proposal the opportunity analyst appends to: two owners on one item.
- The pilot judging the bar: it would read the logbook in its own context.
- A read-only opportunity analyst: every latent gain would be a guess, never a measurement.
- One proposal per kind: four items for one case.
- Widening every analysis, a one-line fix included: an Opus run after each. A bar on slices alone: a long hunt for a tiny fix is never widened.
- Posting tickets unasked, or chaining new analyses from the rows: a spend cap must come first.
- Seeds alone for QA: they prove the search finds a planted sibling, not that its judgement holds on a real case.
- Folding the five crew-kind lists (JS, CSS, Rust, JSON) behind one generated list: not asked for.

## Consequences

- Under the bar the problem analyst proposes as before and no opportunity analyst is spawned; over it, the problem analyst posts no proposal.
- `fixtures/debug-repo` gains a fifth seed, kind `latent`: `restockList` in `src/stock.js` has the `find`-in-a-loop weakness of `src/report.js`, off the reported path and reported by nobody, and `npm run bench` times it as `stock-fast` and `stock-slow`. An analyst's copy leaves `PLANTED.md` out, so only the search finds it.
- Whether the rows are worth their cost on a real system is shown only by QA's walkthrough, where the user marks each row keep or drop.
