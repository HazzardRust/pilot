---
status: proposed
date: 2026-12-30
tags: [cli, update, liveness, rune, download]
supersedes: []
superseded_by: []
paths: [deck/stop.mjs, deck/procs.mjs, scripts/update.mjs, deck/rune-bin.mjs]
---
# `pilot stop` closes idle sessions and the deck, and an update brings its own Rune

We decided that an open session still blocks `pilot update`, and that a new command, `pilot stop`, clears the way: it closes
every idle pilot session, then the deck. The refusal names each open session and that command.

- **An open session keeps blocking.** The old reason, that an update replaces the files its agents run from, no longer
  holds: Claude Code keeps the old version for at least 14 days. The reason now is the store. A newer deck can convert it,
  and an older session that finds no deck starts its own older one, which refuses the converted store. We tried this from
  0.9.20 to 0.9.21.
- **Ending a process takes two proofs from one fresh process list**: its command line is a pilot deck client, or the
  `claude` that started it, and its start fits the session on record. `isLive` is no proof, because it answers live when it
  cannot tell. An unreadable list ends nothing.
- **Only the session's window is ended, never its process tree**, because the deck may be in the tree of the session that
  started it.
- **The deck goes last**, and stays while a session is left open, a landing is in flight or an agent it started is up.
- **Work in progress is left**: a landing, an agent with no recorded end, or a live co-pilot. `--force` closes such a
  session too, and still never cuts a landing.
- **`pilot update` fetches the installed version's Rune**, by the same pinned hash. This changes ADR 0224, where only
  `pilot deck` downloaded, and ADR 0197's "no downloader of its own". A failed download never fails the update.

We rejected letting an update through with sessions open, stopping the deck first, and ending process trees.

**Consequences**: nothing records a session that is mid-answer with no agent, so `pilot stop` closes it as idle. The release
that ships this cannot fetch its own Rune, because the old version's code runs that update; the next `pilot update` does.
An update made inside Claude Code runs none of this.
