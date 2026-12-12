# steps-thread-explorer: Steps thread takes replies, answered by an explorer

## Overview

- **What changes**: A human-steps thread gets a reply box beside Done. Your reply starts a read-only Sonnet helper straight from the deck, with no pilot turn; it answers there and hands the thread to the pilot when you need a decision or an edit.
- **Why**: Stuck on a step, you had nowhere to ask: the steps thread took no reply.
- **What you'll notice**: Type on a steps thread and an answer appears under it. If the helper can't help, the pilot gets the thread and your question. Only Done closes it.
- **Can it be undone**: Two-way door. No stored shape changes; a revert makes steps threads reply-less again. Replies typed meanwhile stay.

## 1. Problem

The steps thread (ADR 0202) is a record: it takes no reply, so a user stuck on a step cannot ask there. The user wants to reply on it and be answered by a Sonnet explorer with no pilot turn in between; the explorer owns the thread as a read-only helper and can hand it to the pilot.

## 2. Spec

Draft lines 1-6 from the ticket, sharpened against the code; 7 added (trust, main accepted).

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | An open steps thread's page shows a reply box beside Done, and a user reply on it is stored. | `deck/test/steps-reply.test.mjs`: `addReply` on a `steps` item → stored; `replyView` → mode `reply`, no close; the page HTML holds `/reply` and `/close` forms. Looked at on a scratch deck. | 1 box, Done kept |
| 2 | A reply from the deck's own page on a steps thread the pilot has not taken makes it the explorer's and starts one `claude -p --agent pilot:pilot-explorer` in the thread's repo, with no pilot wait handed the reply. *practitioner: support lead — first response without an escalation* | `deck/test/steps-summons.test.mjs`: stub spawn called once with the fixed argv, `cwd` = the repo; `ownerFilter('pilot')` false for the reply. Live on a scratch deck: the child starts and its answer lands. | 1 spawn, 0 pilot hand-offs |
| 3 | The explorer answers there as owner; its answer stops the owner clock; a later reply summons the explorer again, never the pilot. | same file: explorer `deck_reply` → 200; `fallbackDue` overdue [] after its answer; a second reply → second spawn. | 2 spawns, 0 to pilot |
| 4 | The explorer passes the thread to the pilot with `deck_reply` `to: "pilot"`; the reply it held unanswered goes with it to the pilot's wait, and the next reply goes to the pilot with no summons. *practitioner: support lead — an escalation carries the customer's question* | `deck/test/steps-pass.test.mjs`: after the pass, `repliesSince` + `ownerFilter('pilot')` hand the held reply; a third reply spawns nothing. | 1 carried, 0 spawns |
| 5 | Done stays the one close: neither the explorer nor the pilot resolves a steps thread. | `human-steps.test.mjs` close tests green; its resolve-refusal loop gains `pilot:pilot-explorer`. | 0 resolves |
| 6 | An explorer that never starts falls back to the pilot within 30 s; one that dies after taking the reply, 5 min after the hand-off plus the quiet window, with the fallback note naming the explorer. | `steps-summons.test.mjs`: spawn `error` → reply not handed, `fallbackDue` overdue at reply + 30 s; handed and unanswered → overdue at hand-off + 5 min, not before. | 30 s; 5 min |
| 7 | *(added)* Only a reply whose Origin matches the deck's Host starts a process; `PILOT_DECK_NO_START` stops it; the typed reply reaches the explorer as fenced data on stdin, never argv; the explorer has no Bash, no write, never `bypassPermissions`, even in an opted-in repo. | `steps-summons.test.mjs`: no-Origin reply → 0 spawns; `NO_START` → 0 spawns; argv has no reply text, has `--tools` (A1's list) and `--permission-mode dontAsk`, never `bypassPermissions` with the repo opted in; the child env holds no `ANTHROPIC_API_KEY` (A6). | 4 refusals, 0 key vars |
| 8 | *(added)* The summoned explorer session never registers as a pilot run nor takes a reply through the inbox hook; the pilot's wait still gets every reply meant for it. | `hooks/test/inbox.test.js`: an `agent_type` `pilot:pilot-explorer` main session is delivered nothing and the pilot still is; `deck/test/startup.test.mjs`: under the child's `PILOT_DECK_NO_RUN` no run row. Live on a scratch deck: no run by the child, `pilot wait --as pilot --item` prints the carried reply. | 0 runs, 0 replies taken |

## 3. Findings

- `deck/items.mjs:134` `RECORD_KINDS = [KIND_REPORT, KIND_STEPS]`; a record is refused by `addReply` (`store-items.mjs:313`), skipped by `repliesSince` (`store-runs.mjs:95`) and the fallback (`:230`), its user messages hidden from `deck_read` (`server-tools.mjs:437`), its asks refused (`store-items.mjs:395`), no box (`view/reply.mjs:69`, `ui/render-cards.mjs:39`). Steps leaving the list flips every one, as wanted. Mirror: `hooks/lib/deck.js:378`, pinned by `hooks/test/join.test.js:94`.
- `deck/items.mjs:375` `OWNER_KINDS` lacks `explorer`; `:390` `HELPER_KINDS` has it; `:413` `ownerOf` reads a stored owner only if an owner kind. `AUTHOR_KINDS` (`:350`) has `explorer`, so `--agent pilot:pilot-explorer` stamps `explorer` (`hooks/deck-author.js`).
- `deck/session.mjs` `openPilot`: the deck's one agent start today (Start, visible window, `startArgs` from `run-env.mjs:80`, `sessionEnv`, `PILOT_DECK_NO_START`). Nothing headless, no SDK, no resume. `agents/pilot.md:52`: Create threads reach an explorer only through a pilot turn, so not reused.
- `deck/server-routes.mjs:77` `fromOwnPage` gates Start (`:380`); `:247` the `/reply` route; `:766` `createDeckHttpServer({ start = startSession })`, the injection pattern. Every request needs the deck secret (`server-wait.mjs:301`). Rune posts with `Origin` (`deck/rune/src/act.rs:239`) and draws steps' Done from `steps` (`regions/thread.rs:494`).
- `deck/store-runs.mjs:168` `markDelivered`; `:211` `ownersTimeUp` (30 s unclaimed, 5 min after hand-off unless `answeredBy`, `items-answer.mjs:9`); `:261` `fallBack`; `server-wait.mjs:770` the unheard rule; `:751` `fellBackNote` ("cannot be passed back to explorer").
- `deck/store-items.mjs:406` a pass carries only replies never handed (`!deliveredAt`), so a headless explorer's pass would wake nobody (thread-transfer L5: the passer SendMessages; a `-p` child cannot).
- `deck/store-items.mjs:563` `resolveItem` refuses steps for every author already.
- `claude --help`: `-p`, `--agent`, `--tools` (built-ins), `--allowedTools`, `--permission-mode dontAsk`, `--settings`.
- Line bars: `items.mjs` 799, `store-runs.mjs` 795, `server-routes.mjs` 790, `store-items.mjs` 779 of 800.

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Steps reply owner (`deck/store-steps.mjs`) | `claimForExplorer(item): void` | the "first reply makes it the explorer's" rule, kept out of `addReply` | in-process |
| Summons (`deck/explorer-summons.mjs`, new) | `summonExplorer(itemId, deps): { started: boolean, why?: string }`; `explorerArgs({ home }): string[]`; `explorerPrompt(item): string` | spawn, argv, stdin brief, one-per-thread latch and cap, hand-off on `spawn`, re-summons on exit | true external (`claude` CLI, stub spawn in tests) |
| Reply view (`deck/view/reply.mjs`) | `replyView(reads, { id })` unchanged | steps' box rule | in-process |
| Pass carry (`deck/store-items.mjs`, or thread-transfer's `deck/items-pass.mjs`) | `heldOnPass(item, writer): Reply[]` | which replies a pass carries | in-process |
| Owner fallback (`deck/store-runs.mjs`) | `fallbackDue(repo, now, quietAt)` unchanged | nothing new: steps reach it once not a record | local-substitutable (temp store) |

Deletion test: `claimForExplorer` earns its place (else the rule lands in `addReply`, at its bar); the summons is the deck's second process start and must not live in the route; `heldOnPass` is one predicate both thread-transfer's receivers and this explorer use. No fold slice: each seam is created in the slice that uses it.

## 4. Ubiquitous language

- **summons**: the deck starting a `pilot-explorer` on a steps-thread reply. Glossary entry added by S2.
- **steps explorer**: a `pilot-explorer` the deck started on a steps thread (named in full; GLOSSARY's _Avoid: Explorer_ is the Auditor's).
- **hand-off**: `markDelivered` of a reply to a kind; for the summons, on the child's `spawn`.
- **pass**: `deck_reply` with `to`, moving the owner kind.
- **held reply**: a reply handed to the passer and not answered by it.

## 5. Locked decisions

Grilling depth: `forks`, locked (itm_8cdaff4ff817, the user's word); overridden: the pilot recommended every because the deck starts an agent by itself from typed text. The run's ADR: `docs/adr/NNNN-steps-thread-explorer.md` (ADR NNNN), amending 0202 A4 and 0050.

| L | Decision | Rationale | Rejected |
| --- | --- | --- | --- |
| L1 | `steps` leaves `RECORD_KINDS` (both spellings); it stays standing. | The user asked for replies; every record rule is one the steps thread must now drop. | A per-rule exception: six call sites. |
| L2 | `explorer` joins `OWNER_KINDS`, not `PASS_KINDS`; ownership stays by kind. | The fallback, filter and answer clock work unchanged; only the explorer passes away, nobody passes to it. | A new owner model for spawned agents. |
| L3 | The first user reply on a steps thread with no stored owner stores `owner: explorer` in the same write; a stored `pilot` owner (after a pass or fallback) keeps replies the pilot's, no summons. | One write, no race; the pass is final. | Summoning on every reply whoever owns. |
| L4 | Only `fromOwnPage` replies summon; `PILOT_DECK_NO_START` stops it; any other reply stays unhanded and falls back. | Start's rule for a process start. | Refusing the reply. |
| L5 | Trust (main-confirmed): the reply is fenced data in the stdin brief, never its instructions and never argv; no deck tool but reply and pass; `--tools` A1's list, `--allowedTools mcp__plugin_pilot_deck__deck_reply`, `--permission-mode dontAsk`, never `bypassPermissions`; model from the agent definition (Sonnet). | The deck starts an agent from typed text. | The user's bypass opt-in applying here. |
| L6 | The hand-off is `markDelivered(reply, 'explorer')` on the child's `spawn` event; no new fallback code. A spawn that fails leaves it unhanded (30 s); a dead child, 5 min. | Spec 6 is today's fallback. | Exit-code watching. |
| L7 | A pass to the pilot carries the passer's held replies, unhanded again, with fresh `seq` (QA: the pilot's untaken wait skips a handed one). | Else the pilot is never woken (red team). | The explorer restating the question. |
| L8 | Done stays the one close; `resolveItem` unchanged. | ADR 0202 L4. | – |
| L9 | No `agents/pilot.md` edit; the explorer's rules go in `agents/pilot-explorer.md`. | `pilot.md`'s pin is spent by bypass-discoverable. | – |

## 6. Assumed decisions

- **A1** Explorer tools: Read, Grep, Glob, WebFetch, WebSearch; no Bash. Trades: cannot check a step's state with `git`/`gh`. Rejected: Bash. Posted itm_f4920b32111b.
  User: "Read + web, no Bash" (the default, 2026-12-08).
  Verdict: overturned: an agent that reads the user's checkout and can also fetch URLs is an exfiltration path if text in the thread or a fetched page steers it; default Read, Grep, Glob only, no web, no Bash; the user's answer on itm_f4920b32111b decides
  The user chose "Read + web, no Bash" (their press, 05:36:46Z). Pushback open on itm_01ec8adaff1a: web on a headless agent that reads the checkout is an exfiltration path; proposed Read, Grep, Glob only. User on itm_01ec8adaff1a: "Read only, no web" (05:46:33Z). Locked: `--tools Read,Grep,Glob`; no web, no Bash.
- **A2** Working directory: the steps thread's repo (main checkout). Trades: sees whatever is checked out. Rejected: a throwaway worktree. Posted itm_eb31155483cb.
  User: "The steps' repo" (the default, 2026-12-08).
  Verdict: stands — assumed: the steps thread's repo, main checkout, itm_eb31155483cb open
- **A3** A fresh headless `claude -p` per reply, given the whole thread. Trades: tokens and start time per answer. Rejected: a long-lived waiting explorer. Posted itm_c4433aa429e5.
  User: "Fresh one per reply" (the default, 2026-12-08).
  Verdict: stands — assumed: a fresh headless claude -p per reply, itm_c4433aa429e5 open
- **A4** One live explorer per thread, two per deck; replies meanwhile wait for the next summons on exit. Trades: a burst queues. Rejected: no cap. Posted itm_f7c1d5eba832.
  User: "1 per thread, 2 per deck" (the default, 2026-12-08).
  Verdict: stands — assumed: one live per thread, two per deck, itm_f7c1d5eba832 open
- **A5** Headless, no window. Trades: cannot watch it. Rejected: a visible window. Posted itm_8f1c3e9d4c8e.
  User: "Invisible, deck reply only" (the default, 2026-12-08).
  Verdict: stands — assumed: headless, no window, itm_8f1c3e9d4c8e open
- **A6** Billing: the spawn env drops `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_USE_BEDROCK`/`_VERTEX`/`_FOUNDRY`, keeps `CLAUDE_CODE_OAUTH_TOKEN`, never `--bare`, so `-p` runs on the subscription login (docs: in `-p` an inherited key is used silently). Trades: no API routing for these; a settings `apiKeyHelper` still wins. Rejected: inheriting the deck env. Posted itm_19e8e41ee738.
  User: "Strip API-key vars" (the default, 2026-12-08).
  Verdict: stands — assumed: strip the API key variables, keep the OAuth token, never --bare, itm_19e8e41ee738 open; matches the user's standing preference for subscription over metered credits
- **A7** Queue order: thread-transfer lands first; this run merges it and S3 builds on its `items-pass.mjs`. Trades: this ticket waits a run. Rejected: landing first and making thread-transfer rebase its pass lines. Main's call.
  Verdict: stands — the build lane already holds resume-handed-needs, then bypass-discoverable and thread-transfer ahead of this ticket, so waiting costs no extra run
- **A8** QA environment: a scratch deck on this machine from a store export (itm_71bb2cc42cb7, main's).
  Verdict: stands — the user chose Scratch deck on itm_71bb2cc42cb7
- red team: the pass carries only never-handed replies (`store-items.mjs:406`), and the summons hands the reply on spawn, so the explorer's pass would wake no one. Became spec 4, L7, S3.
- red team: `items.mjs` at 799: S1's two list edits rewrite lines in place; doc comments edited, not grown (net ≤ +1).
- red team: `server-routes.mjs` at 790: S2's wiring ≤ 6 lines, the rest in `explorer-summons.mjs`.
- red team: `claudeBin` may resolve a `.cmd` shim, which `spawn` without a shell cannot run; it fails as `error`, so spec 6's 30 s path. S2's live run checks the real path.
- red team: thread-transfer's `PASS_KINDS` is a literal without `explorer`; S1 pins `explorer` out of it.

## 7. Out of scope

Passing a thread back to the explorer; a summons on any thread but steps; a resumed or long-lived explorer session; Rune changes beyond what `replyView` already drives; `agents/pilot.md`.

## 8. Slices

Width 2; longest stem 2.

| S | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | A user replies on a steps thread, and the explorer kind holds it | 1, 5, 6 (30 s) | `deck/items.mjs`, `hooks/lib/deck.js`, `deck/store-steps.mjs`, `deck/store-items.mjs`, `deck/view/reply.mjs`, `deck/ui/render-cards.mjs`, `deck/test/steps-reply.test.mjs` (new), `deck/test/human-steps.test.mjs`, `docs/adr/NNNN-steps-thread-explorer.md` (new), `docs/adr/0202-human-steps.md` | – | typescript, security | [S1](slices/S1.md) |
| S2 | The deck summons a read-only explorer that answers there | 2, 3, 6, 7 | `deck/explorer-summons.mjs` (new), `deck/server-routes.mjs`, `agents/pilot-explorer.md`, `GLOSSARY.md`, `deck/README.md`, `deck/test/steps-summons.test.mjs` (new) | S1 (`OWNER_KINDS` explorer, `claimForExplorer`) | typescript, security | [S2](slices/S2.md) |
| S3 | The explorer's pass takes the user's question to the pilot | 4 | `deck/store-items.mjs` or `deck/items-pass.mjs`, `deck/test/steps-pass.test.mjs` (new) | S1 (`deck/store-items.mjs`) | typescript | [S3](slices/S3.md) |
| S5 | The summoned explorer never takes the pilot's replies *(added)* | 8 | `hooks/inbox-alert.js`, `deck/client.mjs`, `deck/explorer-summons.mjs`, `deck/session.mjs`, their tests | S2 | typescript, security | [S5](slices/S5.md) |

## 9. Acceptance evidence

On a scratch deck seeded from a store export, with a steps thread: the page shows a box beside Done (1); a reply from the page starts one explorer in the repo, no pilot wake (2, 7); its answer lands under the reply with its byline as owner, a second reply gets a second answer (3); asking it to change something, it passes to the pilot, whose wait prints the question (4); Done closes thread and ticket (5); with `claude` off the PATH, the reply reaches the pilot within 30 s (6); a curl reply with the deck secret and no Origin starts nothing (7).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | slice/steps-thread-explorer-s1 | – | pilot-steps-thread-explorer-s1 | – | 1, 5, 6 |
| S2 | planned | slice/steps-thread-explorer-s2 | – | pilot-steps-thread-explorer-s2 | S1 | 2, 3, 6, 7 |
| S3 | planned | slice/steps-thread-explorer-s3 | – | pilot-steps-thread-explorer-s3 | S1 | 4 |
| feature | planned | feat/steps-thread-explorer | – | pilot-feat-steps-thread-explorer | S2, S3 | 1-7 |
