---
status: proposed
date: 2026-12-26
tags: [pilot, deck, crew, gate2, lanes]
supersedes: []
superseded_by: []
paths: [deck/small.mjs, deck/store-small.mjs, scripts/small-size.mjs, skills/pilot-small/SKILL.md, agents/pilot.md, rules/vertical-execution.md, docs/design/run-facts/small-jobs.md]
---
# A small job skips the queue and the full crew, and still needs the user's Sign off

We decided that a job of up to 300 changed lines outside tests, touching nothing protected, starts at once beside
whatever is building. It gets one builder, one separate reviewer and the user's Sign off. Two may run at once in a
repository. Both numbers are the user's (2026-12-26) and live in `SMALL` in `deck/small.mjs`.

## Context

One ticket builds at a time. A fix of about 70 lines took 22 minutes and about 215,000 tokens to plan, was signed, and
still could not start. A signed plan waited about 42 hours for its first commit.

ADR 0168 gave small tickets a lighter crew, and ADR 0301 ended it. This is not that route again:

| | ADR 0168 | Small jobs |
| --- | --- | --- |
| The queue | held the one build lane, so it waited behind a long ticket and a long one behind it | a state of its own, `small`, that no lane reads |
| What says small | the plan's slice count, so it was planned first | the diff, measured by a command |
| Growing | stayed small once signed | the deck refuses the gate2 until the user says so |
| The reviewer | a line the pilot wrote | an agent the tools saw finish (ADR run-facts) |

A self-right (ADR 0301) is unchanged. It repairs a break with no Sign off; a small job is a ticket and has one.

## Decision

- `small` is a ticket state. Every lane reads the states it holds by name, so none picks a small job up or waits for it.
  Its gate2 does not turn it green, so it takes no concluding lane.
- The deck measures the whole branch, from the pilot branch to the pushed tip the gate2 names, never from a base the job's
  own agent wrote down. `pilot land --signed <sha>` then lands that commit or nothing. Past the bar it refuses, and says to ask. Only the user's press
  of `Keep it small`, on a question naming the size, raises it, up to that size.
- Protected work is never small, whoever asks: the pilot answers for it when the job starts, and the deck refuses file
  names that say so.
- A job waiting for its Sign off holds no agent, so it does not count against the two; a `Not yet` makes it count again.
- The reviewer counts only when the tools saw it start and stop, after the last commit the user sent back. A row typed
  into the record does not.

## Consequences

- No fresh pass over the whole feature and no QA. The reviewer, the checks at landing and the user's own look stand in.
- The name check is a floor. Sign-in code in a file called `util.js` passes it, and is the pilot's and the reviewer's to
  catch.
- A builder or reviewer the session spawns without naming a ticket is on no record while a small job is being built.
- Two small jobs and a build can change the same file. The landing merges them one at a time, and a conflict goes to
  the lander as today.
- Two small jobs add up to 4 agents to the main session's 5, itself included. With an architect live, that is one over
  until a builder ends.

## Rejected

- *A second build lane*: it would queue small jobs behind each other and need every lane rule twice.
- *Counting test lines*: it would punish a well-tested fix.
- *A limit the pilot states*: the agent that wants the job small would be the one measuring it.
