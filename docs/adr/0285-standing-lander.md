---
status: proposed
date: 2026-12-14
tags: [lander, landing, gate2, deck, agents, models]
supersedes: []
superseded_by: []
paths: [agents/pilot-lander.md, agents/pilot.md, deck/lander.mjs, deck/headless-start.mjs, deck/store-landers.mjs, deck/store-items.mjs, deck/landing-replies.mjs, scripts/lander.mjs, hooks/context-size-guard.js, docs/design/standing-lander/architecture.md]
---
# The deck starts one standing lander, and the pilot hears only landed or needs attention

We decided that the deck, never the pilot, starts and restarts one Sonnet `pilot-lander` per repository while a signed
gate2 is due there, that this one lander lands every due gate2 in turn, and that the pilot hears two things from a
landing: landed, through the run record's `report due` line, and needs attention, through the lander's
`Needs attention:` reply on the gate2, which the deck gives a `seq`. This amends ADR 0161 L2 and L3, ADR 0150's
Models table, and ADR 0278's one process start, which becomes the first adapter of the deck's headless start.

## Context

Two signed landings waited about seven hours, because the second half of landing (ADR 0161: resolve a conflict, land
again, close the run) began only when the pilot spawned a lander, prompted by a `lander due` line or a hand-off's first
prompt. When a session handed off, or none was open, the spawn waited on memory. The user: the pilot only needs to know
when a landing succeeded and when it needs its attention (itm_9fc73d62a676).

## Decision

- **The deck starts the lander** (L1, L11): `ensureLander` (`deck/lander.mjs`) on a Sign off press, a settled refused
  landing, a lander's exit and the reconcile tick, when the repository has a due gate2 and no live lander. The press's
  `lander due` line and the hand-off's spawn prompt are gone; the pilot spawns no landing lander.
- **One standing lander lands many** (L2, A8): one per repository, its record (`pid`, `startedAt`, `lastMoveAt`,
  `moveless`) in `deck.json` so a daemon restart adopts it; its brief is the due gate2 ids on stdin, oldest first.
- **It ends 55 minutes after its last move** (L3, A2): a move is a lander deck write that changes a landing, or a
  landing settling; its `deck_wait` returns `end: "idle"` then, and the deck kills it at 60 minutes if it lives on.
  Three moveless exits in a row stop the restarts and post one `Needs attention:` line (A9).
- **At its context limit it hands off** (L4, A6): the guard keyed on `PILOT_LANDER=1` has it post a `crew-handoff`
  naming the gate2 in hand and end; the deck's start on its exit names that hand-off in the successor's brief.
- **Two words to the pilot** (L5, L8): the lander is a top-level process with no `main`, so it has no `SendMessage`.
  Its `Needs attention:` reply on a gate2 is stored as a deck line with its byline and a `seq`, which wakes the pilot
  whoever owns the gate2; the same words from any other author, and its `Resolving` and `Land again`, wake no one.
- **Sonnet** (L6): `model: sonnet`. An unsure hunk, a choice between the sides' behaviour, a red outside its hunks or
  a user-only step goes up as `Needs attention: <gate2> <path:line | step>, <side A> or <side B>; default <one>,
  because <why>`, never a guess; it commits nothing for that hunk.
- **Its trust is fixed by the deck** (L9, L10): `claude -p --restricted --agent pilot:pilot-lander`, `--tools
  Read,Grep,Glob,Edit,Bash,Skill`, an allow list of the five deck tools it speaks with, `pilot landing`, `pilot checks`,
  `pilot lander`, edits under the repository's `-land-` dirs and `Skill`, a deny list holding `SendMessage`, `Agent`,
  `Write`, `git push` and `pilot sync`, and `--permission-mode dontAsk`. Its definition's tools line equals that list.
  Git in a kept worktree runs only through `pilot lander <gate2> <op>`, whose dir comes from the deck.
- **It reaches its kept conflict worktree, and only that one** (D1, the user's press "Add the kept worktree only" on
  itm_323219edb19d): `--restricted` confines file tools to the cwd, so the start adds `--add-dir <dir>` for each due
  gate2's `landing.conflict.dir` that `keptWorktree` validates, never the repository or a dir holding it. Its brief
  names each added dir by gate2; a dir the lander cannot read ends its turn so the restart adds it, and one already
  named goes up as `Needs attention:`.
- **The deck finishes the landed run** (D3): the lander has no run id, so it sends no `deck_status`. When the deck
  fills its bodiless closing report, it also stamps the ticket's record `finished: "closing report posted"`
  itself (`deck/closing-report.mjs`). It does not re-ask the pilot's clean-finish check (principles, resolved
  findings), because the user signed the gate2 and it has landed. Nothing chains and nothing is pruned there. Its
  tools hold no `deck_status` either: the allow list and the definition drop it (A12), so an unattended process keeps
  no write to a run record it has no use for.
- **The pre-gate2 routes stay pilot-spawned** (A7): a conflict from QA's `pilot integrate --trial` or a standalone
  sync is still a lander subagent the pilot spawns; it answers in its final message, and the pilot reruns `pilot sync`.

## Rejected

- *The pilot remembering the spawn* (ADR 0161 L2): the failure this replaces.
- *One lander per press*: a cache write and a fresh context per landing.
- *An Opus lander*: Opus settled more hunks alone; the cost was accepted, and an unsure hunk goes to the user instead.
- *A relay through the pilot*: a top-level process has no `main` to message.
- *The user's own allow rules applying to it*: they may allow `Bash(git *)`, and only the deck's land may push.

## Consequences

- A press lands with no pilot session open; the pilot spends a turn only on landed and on needs attention.
- Sonnet resolves fewer hunks alone, so more conflicts reach the user as one `Needs attention:` question.
- `pilot sync` is no longer a lander push: the pilot reruns it after a resolved standalone sync conflict.
