---
status: proposed
date: 2026-12-30
tags: [deck, processes, tickets, windows]
supersedes: []
superseded_by: []
paths: [deck/ticket-servers.mjs, deck/process-facts.mjs, deck/procs.mjs, deck/gc.mjs, deck/store-tickets.mjs]
---
# The deck stops a ticket's dev servers when its work stops

Dev servers that agents started outlived their tickets: on 2026-12-29 five `next dev` servers held over 2 GB. The agents are told to close them, and nothing checked. Nothing owned a server either, since Git Bash and background commands break the chain from a process to its starter. We decided that the deck stops them itself, in plain code on its minute clock, once a ticket is recorded as landed, closed, parked or paused. A released or empty lane is not stopped work, because a lane was seen released while its co-pilot was working.

A process is stopped only on four proofs: it listens on a port or is joined to one that does, its working folder lies in that ticket's own worktree, its environment carries Claude Code's mark, and its start time is unchanged at the stop. The system is asked for all four; the command line proves none of them. Each process is ended alone, never as a tree, because Windows reuses process numbers and a tree can hold a stranger. A folder git lists is the ticket's only as git's list and the run's tags say; a path the run record names proves nothing by itself, and counts only as a leftover beside the main checkout, named after it, that no other ticket's record names. Whatever cannot be proven is left and, where the ticket can be told, named. Of an agent's server on Windows, the two Git Bash wrapper shells above `npm` lack the mark, for a cause we do not know, so they are never stopped; they ended by themselves within 2 seconds of `npm`.

A parked or paused ticket waits until none of its agents has been at work for 10 or 30 minutes, read from the rows the hooks write on its run record. An open walkthrough keeps all of its ticket's servers. A scratch deck does none of this unless told to, since its store may be a copy of the real one.

`pilot gc` no longer calls a `pilot wait` an orphan. A broken parent chain is normal under Git Bash, and a wait ends itself with its session (ADR 0135).

Rejected: the lander or another agent doing it (tokens for a rule); acting inside land, close and park (a crash skips it); matching paths in command lines (misses servers started by a relative path, hits editors); `taskkill /T`; stopping by age, name or port.

**Consequences**: the deck reads other processes' folders and environments, and keeps only the folder and the mark. A server the user starts from inside a Claude session counts as an agent's. A killed agent's missing end keeps a parked ticket's servers until it lands or closes. A leftover that listens on no port is not found.
