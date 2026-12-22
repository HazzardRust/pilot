---
status: proposed
date: 2026-12-16
tags: [usage, status-line, deck, context-guard, chain]
supersedes: []
superseded_by: []
paths: [hooks/lib/usage-state.js, hooks/context-usage-statusline.js, hooks/context-usage-alert.js, hooks/context-size-guard.js, deck/usage.mjs, deck/client.mjs, deck/chain.mjs, deck/posted-step.mjs, docs/design/status-line-truth/architecture.md]
---
# Context usage is kept per Claude session, and a limit past its reset is dropped

We decided that the usage state file keeps each session's context reading under its own Claude session id, that a
deck tab, the context-size guard and the chain all pick a reading by the session that owns the run, and that a
5-hour or weekly limit whose reset time has passed is shown, drawn, alerted and stored nowhere. One module,
`hooks/lib/usage-state.js`, owns the path, the window, the keying and the reset rule. Run `status-line-truth`,
`docs/design/status-line-truth/architecture.md`.

## Context

Every pilot session's status line writes one file, `~/.claude/context-usage-state.json`. Its `decks` map was keyed by
folder, so two sessions in one folder overwrote each other's figure and each tab showed whichever wrote last. A limit
was carried forward past its `resetsAt`: an agent was told to "wrap up now" for a limit that had reset four days
earlier. The path was hard-coded in three places and the 12-hour window in two.

## Decision

- **L1** The `decks` map stays, keyed by session id, each entry carrying its `dir`. An older writer keeps every fresh
  entry whatever its key, so old and new writers can share the file. Rejected: a new `sessions` map, which an old
  writer drops on every write; one file per session.
- **L2** A run's owner is the deck client's `SESSION_KEY`, now `CLAUDE_CODE_SESSION_ID` when the environment carries
  it, else a random UUID as before. No store, route or run-shape change. Rejected: a new field through `/api/runs`,
  which pushes two files past the 800-line bar.
- **L3** One dependency-free CommonJS module, `hooks/lib/usage-state.js`, holds the rules; the deck loads it with
  `createRequire`. Rejected: a fix in each of four readers.
- **L4** The path is `PILOT_USAGE_FILE`, else `~/.claude/context-usage-state.json`, for the writer, the alert hook,
  the guard and the deck alike.
- **L5** `mergeLimit`: a later `resetsAt` wins; for one `resetsAt` the higher reading stays; an expired one is
  dropped. Rejected: last writer wins.
- **L6** A limit with no `resetsAt` is live, since nothing says it reset.
- **L7** The usage log keeps `decks` as folder → ctx, the newest session's per folder, and never a session id
  (ADR 0043).
- **A3** `entryFor` picks the newest entry in the folder whose session owns one of the folder's runs or owns no run
  at all, so a session after `/clear` replaces the old figure. A sibling run's entry is never picked.
- **A4** An entry without `dir` (the old folder-keyed shape) is read as no figure by every new reader.

## Consequences

- Two sessions in one folder each keep their own figure; a tab, the guard and the chain read the same entry.
- A session on an older plugin shows "unknown" on the deck until it restarts, never a wrong figure.
- An unregistered session in the same folder with the pilot status line can show on a tab if it is newer than the
  owner's reading (A3's tradeoff).
