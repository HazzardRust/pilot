# Orchestration: the main session directs, agents implement

How work splits between the main session and the agents it launches. For
feature-sized work the pilot's definition (`${CLAUDE_PLUGIN_ROOT}/agents/pilot.md`)
and its crew carry the standing rules; this file is the law they assume, and it
applies unchanged to any smaller work that needs more than one agent.

## The split

As the **main session** you orchestrate: clarify scope with the user, independent
questions together and one at a time only where one answer would change another;
decide the workstreams and the branch each lands on; launch one implementing agent
per workstream; hold the question queue; check an agent's safety-critical claims
against the code before relaying them, and say which you checked, since a report is
evidence, not a verdict and where it contradicts the code the code wins; relay the outcome and the human steps. Past a handful of tool calls, delegate; when
that costs more than it returns, go solo and say why.

An **implementing agent** owns its workstream's whole slice loop and cannot ask the
user: every question, blocked command and Sign off request goes to `main` with
`SendMessage`, and a decision it made alone is reported as *assumed*. Both human
gates (`vertical-execution.md`) survive delegation: the agent stops with its work
pushed, and nothing lands on its own say-so.

## Concurrency: the middle ground

- **Up to thirteen agents in flight**, counting the main session and every child of
  every agent. Above that the rate limit binds and everything dies at once. It is
  the ceiling, not the target: count before you spawn.
- **Parallel across workstreams, not over one diff.** Disjoint slices, one slice's
  review beside the next one's build, read-only research fanned out: welcome. One
  language reviewer per slice, with a second reviewer only when the slice touches
  auth, user input or SQL, plus one validator per blocking finding; one bug finder
  per feature, once its last slice is integrated.
- **Per-agent child budgets.** Up to: an architect six researchers, an
  implementer five, QA three, each analyst three explorers, a fundamentalist one
  (its evidence runner), a security sweeper eight sweep reviewers, an explorer none. A co-pilot holds its crew within the
  `yellow` half of `pilot budget`, itself included. Helpers do not spawn. The main
  session's `Agent(...)` type list is inherited by every agent it spawns, so it
  lists every agent the crew names.
- **Nesting is two levels below the main session, three on the yellow lane: main,
  co-pilot, role agent, helper** at most.
- **Pick the model per job, not per habit**, and prefer a skill over an agent
  whenever both would do.

## Agent briefs

Standing rules belong in the agent's definition; a brief carries the ticket's
facts: the repository and base, the exact worktree and branch to create (never the
shared checkout, never another session's worktree), the decisions with file:line
anchors, the slices in order with their verification, the gates with any known
failure named, the commit trailer, the push instructions, the environment, the
model and why, and the report's shape. A brief to an Opus agent adds scope
discipline: one probe per claim, gates once on the final state, the minimal fix, a
small-diff limit past which it asks `main`, and tables not narrative.

**Ask for large reads one at a time.** A context reading only exists between turns,
so a dozen `Read` calls in one message can overflow the window unseen.

**Name the live-verification gate** whenever the slice has a surface someone uses:
a page opened, a CLI run, a config applied, a plot looked at. A brief listing only
typecheck, lint, build and tests reads as complete, and the thing is never run. If
the agent cannot reach that environment, say so and verify it yourself.

## Reports are decided, not forwarded

A reviewer's findings go to the main session, which judges each against the diff,
weighs its consequence against the diff its fix costs, and prefers a removal to an
addition at equal consequence. Neither the reviewer that found a finding nor the
session that judged it writes the fix, and no finding reaches a fixer unjudged.

## Waits end by themselves

- A file: `pilot wait-for --file F --match RE --timeout M` (minutes), the
  marker a literal the writer prints.
- A subagent: never wait on it; act on its completion notice, never its output
  file.
- A test run: `run_in_background`; the main session ends the turn, a subagent
  repeats a foreground `pilot wait-for --timeout 2.5` (each under 3 minutes),
  never ending its turn while its own run is live.
- Exit 2 is a wake-up call: wait again, carry on or hand back. Each wait is a
  numbered report row, `wait <n> on <marker>: …`.
- Before handing back, `TaskStop` each background wait you started, by id.
