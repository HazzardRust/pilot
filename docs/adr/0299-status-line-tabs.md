---
status: proposed
date: 2026-12-24
tags: [hooks, status-line, context, deck]
supersedes: [0264]
superseded_by: []
paths: [hooks/lib/usage-line.js, hooks/context-usage-statusline.js, deck/tab-names.mjs, docs/design/status-line-tabs/architecture.md]
---
# The usage line shows ctx as a percentage of the hand-off mark, and tabs read their repository

We decided that the usage line reads `ctx 94% 245k tok - ses 5% 4h 13m - wk 13% 2d 19h` in every client, that `ctx`
is a percentage of the mark at which the session hands off, and that one module, `hooks/lib/usage-line.js`, makes the
segments every client draws. A tab reads its repository's name, and a deck's number is shown nowhere. Run `status-line-tabs`, `docs/design/status-line-tabs/architecture.md`.

## Context

The command line, the web deck and Rune showed different words and figures, and the percentage bands were written three
times. ADR 0264 made `ctx` a count, "never a percentage", because the only percentage to hand was of a window nobody
could see. The user asked for a percentage of the hand-off token count instead.

## Decision

- **L5** `ctx` is the token count over `marksFor(window).hard`, rounded down, and passes 100%; the count stays beside
  it in grey. ADR 0264's reason does not apply: the mark is the point where the hand-off happens. Rejected: a
  percentage of the model's window.
- **L6** `usageLine` decides the figures, the bands and `unknown`, and `lineText` the words; a client only draws them.
  Rejected: the same rules again in JavaScript and Rust, which is how three sets of bands arose.
- **L7** `ctx` keeps the guard's bands, yellow from the advisory mark and red from the hand-off mark; `ses` and `wk`
  keep 80, 90 and 95. In a segment the red of `ctx` is named `high`, since `critical` is the red-backed style of a
  plan limit from 95%.
- **L8** Deck numbers are shown nowhere, which amends ADR 0022 and ADR 0023. A tab, a thread's header and the Close,
  Start, Resume and Create words all read `tabNames`: the repository's name, with parent folders added when two
  repositories share it, and the worktree's folder in brackets when a repository has more than one tab. A number
  meant nothing to the reader, and a tab's name changed with the feature being built. Rejected: always the folder's name.

ADR 0264's count (`contextTokens`, then the transcript, for display only) and the state file's shape are unchanged.

## Consequences

- A missing, stale or reset figure reads `unknown` rather than leaving the line, so its three groups never move.
- The command line's `ses` and `wk` are the state file's merged ones, so it agrees with the deck.
- The command line no longer names the model, the folder or the deck's number: with several terminals open, the line
  does not say which is which.
- A tab's name lengthens when a second tab opens that would read the same, and shortens when that one leaves.
- The store still mints deck numbers, because their map is the list of known folders Create offers.
- `feature` names the run in its record, status heading, report and pull request, and no longer the tab.
- Moving the mark moves the hand-off, the colours and the percentage together.
