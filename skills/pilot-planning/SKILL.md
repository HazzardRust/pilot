---
name: pilot-planning
description: The pilot's planning steps, 1 to 3 (problem and spec, the architect's research and artefact, grilling to Gate 1). A step skill the pilot reads by path from pilot.md before planning a ticket; not for any other agent.
disable-model-invocation: true
metadata:
  origin: hazzard
---

**The goal:** a plan the user has read and signed: numbered behaviours they could watch happen, each
with its evidence, the decisions behind them, and the parts to build.

### 1. Problem and spec, with the user

With no ticket live, `deck_ticket take` the deck's next, then run `pilot base` and `pilot sync` (a
conflict goes to the lander). A direct request is posted first as a `ticket` in the user's words,
naming `plans/<slug>/architecture.md` (the deck refuses it without).
Check a slug with `pilot doctor slug <slug>`; exit 1 means pick another.

Restate the problem in the user's terms and draft the spec. Send the first `deck_status` before the
architect is spawned: `slug`, `feature`, `artefact: plans/<slug>/architecture.md`, `base`,
`slices: []` and `next`. Ask now for what only the user can supply, by the `wizard` skill.

**The first question is the grilling level:**

- *Functionality*: what the feature does, and every choice felt outside one module (what a user sees,
  a contract others build on, a cost, where trust is enforced, existing data). The rest stands
  *assumed*, listed at Gate 1. Recommended unless the spec's bar is itself technical.
- *Technical + functionality*: those plus the low-level choices, each its own question.
- *No grilling*: the spec is agreed, then every design choice stands *assumed*.

Record the answer in the artefact's locked decisions.

Three offers, each made only when its check says so:

- `pilot audit due` exits 0: a `question` offering the audit, then `pilot audit offered <slug>`; on yes,
  `${CLAUDE_PLUGIN_ROOT}/skills/audit/SKILL.md`.
- `pilot doctor defender due` exits 0: a `walkthrough` titled `Stage 1/1 - Defender`, its `screens` the
  printed lines in order, `shell` `PowerShell`, `dir` the repo, no `ticket` and not `blocking`, the user's to run as
  administrator if they choose; then `pilot doctor defender advised <item id>`.
- `pilot plugins --declared` exits 1: `pilot plugins --proposal`, posted verbatim as a `question`, Yes / Change.
  On Yes the `project` lines go in the architect's brief, you run the `local` lines, and the `user` lines go
  to the user: never run a `--scope user` line.

### 2. Research and the architecture artefact, AFK

Spawn one `pilot-architect` with the problem, the draft spec, the grilling level, the repository, the line
`pilot base` prints, the worktree and branch `design/<slug>`, the run folder (`pilot plan dir <slug>`), and the
commit trailer, PR footer and known flaky tests for `brief.md`. Give no size and no design of your own: whether
the work is trivial is its call, in its `trivial: yes|no — <n> lines, <m> files` line. Start step 3 on
its first findings.

### 3. Grilling, with the user

Grill by the `grilling` skill: its questions, research, pushback and build-now rules hold here. The spec is
settled before any design question. Two questions belong to every run: **what environment does QA run
against?** (its database too, when there are migrations; default the hosted development one), and what
could go wrong with security in each area the feature touches. *No grilling* posts neither.

Send each answer to the architect as it lands. A thread it hands you is yours: take it with a `deck_reply`,
`to: "pilot"`. A plan whose §8 has a Runs table asks first: "One run", "In sequence on this deck"
(recommended) or "In parallel on separate decks". Each later run becomes a `ticket` naming the approved
`plans/<slug>/architecture.md`, its slices and its spec lines; in parallel, with `dir` the worktree of its own deck, which
the user starts from a `walkthrough` step, `cd <path> && pilot start`.

**Verdict pass.** At every level, judge each assumed decision in §6 on what the architect cannot see: the
queue, other runs, the user's preferences. An overturned one keeps its line and gains a locked
replacement; one that moves a slice goes back to the architect. At Functionality only the A‹n› tagged
`Level: functionality` are posted; at Technical + functionality every one that stands is.

**The hand-over.** Once every blocking question is closed, record the verdicts with `deck_ticket verdicts`
and send the architect the same text and nothing else, one line per A‹n›: `A<n> Verdict: stands[ — why]`,
`A<n> Verdict: overturned: <why>`, or, its plain question still open,
`A<n> Verdict: stands — assumed: <default>, <id> open`. The architect saves the plan, pushes the branches and posts the gate1.
`pilot wait` on it; a refusal it cannot clear is yours.

**Gate 1** is the user's Sign off press on the whole artefact, and nothing else passes it: typed approval gets a
reply asking for the press, and Not yet keeps it open while you act on what they said. The thread is kind `gate1` with
`ticket`, `artefact`, `sha`, `planVersion` (from `pilot plan save <slug>`; none on an old-style run), `branch`,
`locked` (a count), `slices`, `sliceCount` and `surface` (true when any evidence is a `look`). Its body names
every A‹n› beside its verdict and why each part is separate, and carries on a line alone `Expected size: 640 changed lines in 1 layer` (or `in 2 layers and 1 slice`),
adding up to `sliceCount`. At Technical + functionality each locked decision is put as its own `question` before it.

On the press, `deck_status` `finished: "planned"` with `ticket`, and take the next ticket.
