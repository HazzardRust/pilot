---
status: proposed
date: 2026-12-27
tags: [deck, threads, ownership, session-start, pilot, qa, architect, lanes]
supersedes: []
superseded_by: []
paths: [deck/items-pass.mjs, deck/store-items.mjs, deck/record-answer.mjs, hooks/lib/start-digest.js, agents/pilot.md]
---
# A thread names the agent a fresh pilot starts on it

We decided that every thread carries a default agent, `defaultAgent`, set when it is posted, and that a pilot starting
fresh is told to start that agent rather than work the thread itself. A pilot that started with a QA walkthrough open
was told to take it, worked it by hand and started no co-pilot, so both lanes stood empty.

The poster may name the agent. Left out, a walkthrough naming a ticket gets QA, a question on a ticket still being
planned gets the architect, and any other thread gets its author's kind. A thread stored before this reads the same
rule on each read, so there is no migration. A chat, a user's thread, a ticket and a gate1 stay the pilot's.

The default says who to start and locks nothing. The owner (ADR 0041) still says whose the replies are, and the pass
rules (ADR 0277) are unchanged, so a thread the pilot holds goes to its agent by a pass. We rejected making the default
the owner at post, because every reply on a pilot's own question would then wait 30 seconds for an agent nobody started.

The session start lists each open thread whose default agent has none of its kind seen lately, and the pilot fills its
empty lanes before it works through them. A reply that fell back to the pilot (ADR 0045) names the thread's agent; the
pilot answers it only when that agent cannot be started. An agent can outlive a `/clear` or a deck restart unseen, so in
both the pilot messages a running one first and starts one only when none answers, which keeps one writer on a branch.
While the user has the deck paused, the start names no agent, as it names no next ticket.

**Consequences**: liveness is per kind and repository, so one live QA hides a second ticket's walkthrough from the list
until it ends. A report is a record and is never listed, and a steps thread keeps the explorer the deck starts for it.
