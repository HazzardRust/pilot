---
status: proposed
date: 2026-12-08
tags: [permissions, auto-mode, start, doctor, install]
supersedes: []
superseded_by: []
paths: [docs/design/bypass-discoverable/architecture.md, scripts/bypass.mjs, bin/pilot.mjs, deck/doctor-bypass.mjs, hooks/lib/blocked.js, docs/INSTALL.md, README.md]
---
# The bypass opt-in is named where a user meets the pilot

We decided that the places a user meets the pilot name `pilot bypass on` and its cost, once each per repository, and that only the user ever turns it on: the install's step-10 report, the README, `pilot doctor`, the first `pilot start` in a repository and the first auto-mode `Blocked:` item there. This builds on ADR 0268, which shipped the opt-in with no surface that said it existed.

## Context

`pilot bypass on` opts a repository out of auto mode's classifier (ADR 0268), but not the install's report, not `pilot start`, not `pilot doctor`, and no `Blocked:` item pointed to it. The user: "i as a user wouldnt have even known to ask for this option." The pilot may raise it; ADR 0268 A2 keeps the turning-on with the user's terminal. `docs/INSTALL.md` also told the user to start with `pilot run`, a command that prints `there is no "run" command`.

## Decision

- **L1 `bypass.json` keeps its one writer.** The told marker is its own store file, `~/.claude/pilot/bypass-told.json` `{ repos: [{ repo, where, at }] }`, keyed by the main checkout (the repository of `git rev-parse --git-common-dir`) so every worktree of a repository shares one mark, and written by `scripts/bypass.mjs` only. Rejected: a field in `bypass.json`, which would make `pilot start` and a hook writers of the trust file (ADR 0268 A1, A2).
- **L2 No hint on an ask-rule refusal.** Bypass lifts no ask rule, so naming it on a `refused` item misleads. Rejected: every `Blocked:` item.
- **L3 Read, then record.** `bypassHint` only reads; the caller records once the line is shown, so a failed post does not use the hint up. Rejected: one take-and-record call.
- **L4 Fails open.** No repository, an unreadable marker or log, a missing deck: no line, nothing thrown; the start and the post go on unchanged.
- **L5 The wording never says "bypassed".** Only a bypassed start prints that word, so the hint says `pilot bypass on`. Rejected: editing that pin.
- **L6 The pilot names, never sets.** `agents/pilot.md` gains one clause: a refused file edit's question adds what `pilot bypass hint blocked` prints. The pilot runs no `pilot bypass on`; the guard is ADR 0268 A2's.
- **A1 Once per pathway, not once in total.** `start` and `blocked` each tell once, up to two mentions per repository. Rejected: once total, where the start hint would use up the refusal moment.
- **A2 The hint carries this repository's `classifier.log` count** over the last 30 days, when above 0. The count includes no-verdicts that re-ran; it keys by the main checkout (A3). Rejected: a plain hint.
- **A3 The marker keys by the main checkout, not the toplevel.** Every crew slice runs in its own worktree, where the blocked pathway fires, so a toplevel key would tell once per slice worktree. Rejected: the toplevel key `bypass.json` uses.
- **A4 The blocked pathway runs through the hook and the pilot both.** Rejected: the pilot's prompt only, which never sees crew Bash denials and keeps no record across sessions.
- **A5 QA runs on this machine**, in a throwaway repository with an isolated pilot home. Rejected: the user's own repository and home.
- **A6 `pilot bypass on` or `off` marks the repository told for both pathways**, so a repository that chose never hears the hint again. Rejected: telling an opted-out repository at its next refusal.
- **Doctor.** `bypassRow({ home, cwd })` adds one step for the repository `cwd` is in: `this repository: on; pilot bypass off reverts it` or `this repository: off; pilot bypass on, typed in a terminal, opts it in`, none outside a repository. The row's verdict stays `pass` and its detail still lists the opted-in repositories.
- **Docs.** `docs/INSTALL.md` step 10 tells the installing agent to report `pilot bypass on`, its cost and that the user types it; the install runs it never and asks no question about it. Every `pilot run` there becomes `pilot start`. The README's Install section and Features list carry one paragraph and one bullet.

## Consequences

- A new user hears of the opt-in at install, in the README and in `pilot doctor`, and a repository's first start and first auto-mode denial each mention it once.
- The told marker is a small store file nothing else reads; a revert removes the lines and leaves it behind harmlessly.
- A user who turned it off is never re-told (A6).
- New tests that spawn git move the gate's pinned spawn ceiling (`scripts/gate.mjs`); each slice reports its delta.
