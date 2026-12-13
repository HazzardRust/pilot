---
status: proposed
date: 2026-12-08
tags: [deck, human-steps, threads, explorer]
supersedes: []
superseded_by: []
paths: [deck/items.mjs, hooks/lib/deck.js, deck/store-steps.mjs, deck/store-items.mjs, deck/view/reply.mjs, deck/ui/render-cards.mjs, deck/ui/render-parts.mjs, deck/explorer-summons.mjs, deck/server-routes.mjs, agents/pilot-explorer.md, docs/design/steps-thread-explorer/architecture.md]
---
# A steps thread takes replies, and an explorer owns them

We decided that a human-steps thread takes the user's replies: a reply box sits above Done, the first reply makes the thread the
explorer's, and the deck starts a read-only `pilot-explorer` to answer it there, with no pilot turn in between. This amends ADR 0202
A4, which made the steps thread a record, and ADR 0050, which named the deck's one process start.

## Context

A user stuck on a step had nowhere to ask: the steps thread (ADR 0202) was a record and took no reply. They asked to reply there and
be answered by a Sonnet explorer, which hands the thread to the pilot when an answer needs a decision or an edit.

## Decision

- **Not a record** (L1): `steps` leaves `RECORD_KINDS` on both sides of the hooks line (`deck/items.mjs`, `hooks/lib/deck.js`). It
  stays standing, so it still never holds the Stop gate. Every record rule (no reply, no box, no waiter, no fallback) drops for it.
- **The explorer is an owner kind** (L2): `explorer` joins `OWNER_KINDS`, not `PASS_KINDS`. The fallback, the owner filter and the
  answer clock work unchanged; the explorer may pass a thread away, and nobody passes one to it.
- **The first reply claims it** (L3): `postSteps` stores no owner; `addReply` runs `claimForExplorer` in the reply's own write, so
  a steps thread with no stored owner becomes the explorer's. A stored `pilot` owner (after a pass or the fallback) keeps every
  later reply the pilot's.
- **The summons** (L4-L6): only a reply from the deck's own page starts `claude -p --agent pilot:pilot-explorer` in the thread's
  repository; `PILOT_DECK_NO_START` stops it. The typed reply is fenced data on stdin, never argv; the child has `Read`, `Grep` and
  `Glob` only, `--permission-mode dontAsk`, never `bypassPermissions`, and no API-key variables. The hand-off is `markDelivered` on
  the child's `spawn`; a spawn that fails leaves the reply unhanded, so the fallback brings it to the pilot after 30 s.
  Its settings file denies every deck tool but `deck_reply`, and the plugin's browser, because a user's settings may allow
  `mcp__plugin_pilot_deck__*` and a deny wins. One live child per thread, two per deck (A4); a child's exit summons again
  for a reply typed while it lived (`deck/explorer-summons.mjs`).
- **A pass carries the held reply** (L7): a pass to the pilot carries the replies its passer held unanswered.
- **The explorer passes only its steps thread, to the pilot** (S4, A1): `addPilotMessage` refuses an explorer-stamped pass
  on any other thread or to any other kind, before the thread is written. Its reply on another pilot-owned thread stays
  allowed, as for every helper; it carries no `seq`, so it wakes no one.
- **Done stays the one close** (L8): the box draws no Close, and `resolveItem` still refuses a steps thread for every author.

## Rejected

- *A per-rule record exception for steps*: six call sites, each a place to forget one.
- *A new owner model for spawned agents*: ownership by kind already carries the fallback and the filter.
- *Summoning on every reply whoever owns*: a thread passed to the pilot would summon behind its back.
- *The user's bypass opt-in applying to the summons*: the deck starts this agent from typed text.

## Consequences

- An open steps thread shows a reply box above Done; a reply on it reaches no pilot wait until the explorer passes the thread or
  the fallback takes it.
- The daemon starts a third kind of process, a headless explorer, beside the browser opener and Start's window.
- A steps thread posted before this change stored `owner: pilot`, so its replies stay the pilot's and summon nothing.

## Amends

- ADR 0202 A4: `steps` leaves `RECORD_KINDS`; it stays in `STANDING_KINDS`.
- ADR 0050: the deck may start a headless, read-only explorer on a steps-thread reply from its own page.
