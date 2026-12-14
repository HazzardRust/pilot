# standing-lander: the deck starts one lander, it lands every signed Gate 2, the pilot hears only landed or needs attention

## Overview

- **What changes**: When you press Sign off, the deck itself starts one Sonnet agent that lands the feature. That one agent lands every signed feature in the repository in turn. It retries a landing that was refused. It stops 55 minutes after it last did anything, and a fresh one takes over when its context fills. The pilot no longer starts it.
- **Why**: Two signed landings waited about 7 hours, because starting the landing agent was a step the pilot had to remember.
- **What you'll notice**: Press Sign off, with or without a pilot session open, and the feature lands. The pilot hears one line when it lands, or one line when something needs a decision.
- **Can it be undone**: Two-way door. A revert brings back the old step; the deck ignores the record it adds.

## 1. Problem

Landing is two halves: the deck runs `pilot land` on a Sign off press (ADR 0111), and a `pilot-lander` resolves conflicts, re-lands refused landings and closes the run (ADR 0161). The second half starts only when the pilot spawns it, prompted by a `lander due` line or a hand-off's first prompt. When a session hands off or no session is open, the spawn waits on memory. The user: "i dont think it should be on you to remember … the pilot only needs to know about when a landing succeeded, and when a landing needs its attention" (itm_9fc73d62a676).

## 2. Spec

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | The deck starts the lander, never the pilot: when `landerDue(repo)` is non-empty and no lander is live in that repo, on a Sign off press, a settled refused landing, a lander's exit and the deck's reconcile tick. After an idle end it starts again only on a new Sign off press, a landing that settles, or a reply by the user or the pilot on a due gate2's thread; an idle exit counts toward no crash cap (L12). *assumed A1 (start when due, not at ticket start)* | `deck/test/lander-start.test.mjs`: a press with none live → 1 stub spawn, 0 pilot-facing lines; a press with one live → 0; red before, green after. | 1 start, 0 pilot turns |
| 2 | One lander lands every due gate2 in its repo, oldest first, and retries a refusal with no conflict itself (`checks none`/`pending` once `pilot checks --wait` reports; a moved base) with `Land again`. | `lander-start.test.mjs`: two presses → 1 spawn, brief names both ids in press order; live run: both land in order, one lander pid. | 2 landed, 1 process |
| 3 | The lander ends 55 min after its last move (A2); the next due landing starts a fresh one. | `deck/test/lander-idle.test.mjs` on an injected clock: its `deck_wait` returns no end at move + 54:59, `end: idle` at + 55:00; the pid is killed at + 60:00 if still live. | 55:00 ± 0, backstop 60:00 |
| 4 | At its context limit the lander posts a `crew-handoff` naming the gate2 in hand and ends; the deck's start on its exit briefs the successor with that crew-handoff and the due gate2s. | `hooks/test/context-guard-lander.test.js`: a `PILOT_LANDER=1` top-level crossing the hard mark → the lander's text, never `pilot handoff`; `lander-start.test.mjs`: exit with an open lander crew-handoff → brief names its id. | 1 successor, gate2 named |
| 5 | The pilot hears two things: landed (the record's existing `report due` line) and needs attention (the lander's `Needs attention:` reply on the gate2, which the deck gives a `seq`). No landing spawn is the pilot's. | Read: `agents/pilot.md`, `skills/pilot-concluding/SKILL.md` hold no `lander due`, no landing spawn, no "Spawn pilot-lander"; `deck/test/lander-attention.test.mjs`: a lander `Needs attention:` reply → 1 seq'd line; a `Resolving` → none. | 2 kinds of line, 0 spawns |
| 6 | The lander runs on Sonnet; it lands clean merges, resolves plain conflicts, and replies `Needs attention:` on an unsure hunk, a trade-off or a user-only step, never a guess. ADR 0150 amended. | Read: `agents/pilot-lander.md` (`model: sonnet`, the standing loop, the unsure-hunk rule), ADR 0150's lander row; `scripts/test/lander-wording.test.mjs` pins the model line. | zero guessed hunks, one model line |
| 7 | A landing signed with no pilot session open still lands. | Live run, scratch deck and scratch remote: press Sign off with no pilot session; `landed` on the gate2 and the report posted. | 1 landed, 0 sessions |
| 8 | *(added, security)* The lander starts only with a signed gate2 due, with a fixed argv: `claude -p --restricted [--add-dir <kept dir>]… --agent pilot:pilot-lander --settings <file> --tools Read,Grep,Glob,Edit,Bash,Skill --allowedTools <§5 L9 list> --permission-mode dontAsk`, cwd the gate2's repo, ids on stdin as data, API-key variables dropped. A `<kept dir>` is a due gate2's `landing.conflict.dir` that `keptWorktree` validates, never the repo or its parent (locked decision changed by the user's press "Add the kept worktree only" on itm_323219edb19d, S9). Every push stays the deck's own land on `Land again`. | `lander-start.test.mjs`: argv equals the fixed list; 0 spawns with no signed gate2; env has no `ANTHROPIC_API_KEY`; `PILOT_DECK_NO_START` → 0. Live: a `git push` from the lander is denied. | 0 starts unsigned, 0 pushes by it |
| 9 | *(added)* A lander that exits 3 times running with no move is not restarted; the pilot gets one `Needs attention:` line naming the repo. *practitioner: SRE — crash-loop backoff* | `lander-start.test.mjs`: 3 moveless exits → no 4th spawn, 1 seq'd line. | 3 tries |
| 10 | *(added)* While the deck runs, no due gate2 waits more than 60 s with no live lander, a daemon restart adopts a live lander and starts no second. *practitioner: release engineer — merge-queue latency, read from the deck's own landing records* | `deck/test/lander-idle.test.mjs`: reconcile tick with due and none live → start; adopt with a live recorded pid+startedAt → 0 starts. Live: press→`landed` time read off the gate2's `landing` record. | ≤ 60 s, 1 lander |
| 11 | *(added)* The lander never registers as a pilot run nor takes the pilot's replies through the inbox hook. | `hooks/test/inbox.test.js`: `agent_type` `pilot:pilot-lander` main session gets nothing; `startup.test.mjs`: `PILOT_DECK_NO_RUN` → no run row. | 0 runs, 0 replies taken |

## 3. Findings

- Landing today: press → `noteLaneFilled` + `startLanding` (`deck/server-routes.mjs:279-281`); child `node bin/pilot.mjs land`, pid held, adopted on restart (`deck/landing.mjs:293-301, 379`); exit 0/1/3 (`scripts/land.mjs:518`); queue by `pressedAt` (`landing.mjs:452`).
- `Land again` from the lander lands fresh after a no-conflict refusal (`deck/landing-replies.mjs:74-82`); `Resolving` stops the 15-min conflict clock (`store-items.mjs:473`).
- `landerDue` (`landing-replies.mjs:98-105`) returns `[]` once any gate2 holds a lander `Resolving` (`claimed`, :91): a dead lander's claim blocks every successor. Moved to the live record (A5).
- Producers of the pilot's spawn: `noteLaneFilled` `lander due: spawn pilot-lander` (`store-items.mjs:451-461`); `firstPrompt` "Spawn pilot-lander" (`deck/run-look.mjs:90-93`); its regex `hooks/handoff-mod.mjs:19`; prose `agents/pilot.md:5, 247, 269`, `skills/pilot-concluding/SKILL.md:81-85`. "Owed: land again" exists nowhere (`deck/owed.mjs:19` lists the only reasons).
- The route: steps-thread-explorer (PR #241, not yet on the base at 397493be) starts `claude -p --agent pilot:pilot-explorer` from the deck (`deck/explorer-summons.mjs`): absolute `claudeBin`, settings file with deny rules, `dontAsk`, stdin brief, env less API keys plus `PILOT_DECK_NO_RUN`, `exit` in memory only. **This run stacks on it**: S1 folds that start behind one seam; once #241 lands, `feat/standing-lander` merges the pilot branch in.
- Probe 1, cache: `claude -p --model sonnet --output-format json` (2.1.346, this machine, 2026-12-13): `ephemeral_1h_input_tokens` 31190, `ephemeral_5m_input_tokens` 0. A deck-started process gets the 1-hour cache; 55 min fits.
- Probe 2, end and limit: the deck tracks no crew `claude` by pid (`deck/agents.mjs` roster is in memory); `isRunning` + `startedAt` match exists (`deck/runs.mjs:176-183, 259`). The context guard reads a top-level process with no `agent_id` as the pilot and would tell it `pilot handoff` (`hooks/context-size-guard.js:313-329, 401-424`); nothing starts a successor today (`deck/crew-handoff.mjs`).
- Probe 3: the removal list above is exact for the base.
- `claude --help` (2.1.346): `--restricted` ignores user, project and local settings; managed and `--settings` apply. Whether plugin MCP and hooks load under it is S2's first behaviour.
- `deck_wait` blocks up to 55 min (`deck/tools.mjs:94`); `report due` is the record's deck line that wakes the pilot (`deck/items-bounds.mjs:48`).
- `deck/budget.mjs:17` already keeps a slot for a lander inside the 13; unchanged.

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Headless start (`deck/headless-start.mjs`, new, S1 fold) | `startHeadless(spec, deps): { started, why?, child? }`; `headlessEnv(env): Env` | absolute `claude`, settings write-rename, API-key drop, `NO_START`, spawn options, stdin brief; explorer-summons becomes its first adapter, the lander its second | true external (stub spawn) |
| Standing lander (`deck/lander.mjs`, new) | `ensureLander(repo, deps): { started, why? }`; `landerArgs(repo, home): string[]`; `landerBrief(items, repo): string`; `noteLanderMove(repo, at)`; `landerWaitEnd(record, now): number`; `reconcileLanders(deps)` | when to start, live record, exit→restart, crash cap, idle clock, backstop kill, adoption | true external + local-substitutable (temp store) |
| Lander record (`deck/store-landers.mjs`, new) | `readLander(repo)`, `writeLander(repo, record \| null)` | `{ pid, startedAt, lastMoveAt, moveless }` in `deck.json` | local-substitutable |
| Lander ops (`scripts/lander.mjs`, new) | `pilot lander <gate2> status\|diff\|log\|show\|add <paths>\|commit\|gate\|prune` | the dir from the gate2's kept worktree (`keptWorktree`), fixed git argv, the slug from the run | true external (git) |
| Landing queue (`deck/landing-replies.mjs`) | `landerDue(items, repo)` | loses `claimed` | in-process |
| Context guard (`hooks/context-size-guard.js`) | its advice for `PILOT_LANDER=1` | — | in-process |

Deletion test: `noteLaneFilled`'s lander half and `firstPrompt`'s spawn vanish (nothing calls for them); `landerDue` survives (three callers); the explorer's spawn code would reappear in `lander.mjs`, so it folds (two adapters, a real seam).

## 4. Ubiquitous language

- **Standing lander**: the one deck-started `pilot-lander` process live in a repository.
- **Due**: a gate2 `landerDue` names: signed, or landed with its ticket open.
- **Move**: a lander act that changes a landing (A2); waits are not moves.
- **Idle end**: 55 min after the last move, when the lander's wait returns `end: idle`.
- **Needs attention**: the lander's one word to the pilot besides landed.

## 5. Locked decisions

Cited: itm_7f60d7fbc1fc (user, via the proposal's Yes) for L1-L6. The run's ADR is `docs/adr/0285-standing-lander.md` (ADR 0285), amending ADR 0150, 0161 and steps-thread-explorer's.

| L | Decision | Rationale | Rejected |
| --- | --- | --- | --- |
| L1 | The deck starts and restarts the lander, never the pilot. | Remembering is the failure. | A `lander due` line the pilot acts on (today). |
| L2 | One standing lander lands many. | One cache, one context for a run of landings. | One lander per press. |
| L3 | It ends 55 min after its last move; no keep-alive. | The 1-hour cache (probe 1). | A fixed TTL from start; a keep-alive ping. |
| L4 | At its context limit it hands off; the deck starts the successor. | L1. | The pilot spawning it. |
| L5 | The pilot hears only landed and needs attention. | Pressure off the pilot. | A line per landing step. |
| L6 | Sonnet; an unsure hunk goes up, never a guess. ADR 0150 amended. | Cost; Opus settled more alone (accepted cost). | Opus lander. |
| L7 | A landing signed mid hand-off needs no rule: the old lander's exit runs `ensureLander`, and the new gate2 is due. | Falls out of spec 1. | A hand-off queue. |
| L8 | The lander is a top-level process: no `SendMessage`; it speaks only on the deck. | It has no `main`. | A relay through the pilot. |
| L9 | Trust (A10, main-confirmed): `--restricted`; `--add-dir <kept dir>` for each due gate2's validated kept conflict worktree and nothing else, never the repo's parent (changed by the user's press "Add the kept worktree only" on itm_323219edb19d: `--restricted` confines file tools to the cwd, which the `Edit` rule alone did not lift); `--tools Read,Grep,Glob,Edit,Bash,Skill`; allow `mcp__plugin_pilot_deck__deck_read`, `deck_reply`, `deck_post`, `deck_wait`, `Bash(pilot landing *)`, `Bash(pilot checks *)`, `Bash(pilot lander *)`, `Edit(<checkout>-land-*/**)`, `Skill`; deny `deck_resolve`, `deck_ticket`, the plugin's browser, `Write`, `NotebookEdit`, `WebFetch`, `WebSearch`, `Agent`, `SendMessage`, `PowerShell`, `Bash(git push*)`, `Bash(pilot land)`, `Bash(pilot sync*)`; never `bypassPermissions`, never `--bare`; env less API keys, plus `PILOT_DECK_NO_RUN=1`, `PILOT_LANDER=1`. | A process the deck starts merges; only the deck's land pushes, and only on a signed gate2. | The user's allow rules applying (they may allow `Bash(git *)`). |
| L10 | Git in a kept worktree goes through `pilot lander <gate2> <op>`: the dir comes from the deck, never the model. | No `git -C <any dir>` rule. | Allow-listing git verbs. |
| L11 | The deck's `lander due` line and `firstPrompt`'s spawn go in the same slice that starts the lander (S2). | Half-built, both would start a lander: two in one repo. | Removing them with the prose (red team). |
| L12 | After an idle end the deck restarts no lander, on its exit or its tick, until something is new: a Sign off press, a landing that settles, or the user's or the pilot's reply on a due gate2 (the answer under a `Needs attention:`). An idle exit is no crash (A9), and the backstop's kill, past the idle end, is an idle exit too. Locked change: the user's press "Reword spec 1 as built" on itm_1e7c335a2cad, after QA found a lander restarted every idle end under an unanswered `Needs attention:` (QA-F2). | L3: an idle end ends it; the answer is what is new. | Restarting on every exit while a gate2 is due (a keep-alive, and a false crash line after three). |
## 6. Assumed decisions

- **A1** Start when a landing is due, not at ticket start (question itm_36fda1047a7d). Default: start on due. Trade-off: none lost; a ticket-start lander idles out at 55 min, hours before its gate2, a ~31k-token cache write for nothing. Rejected: the user's "spawn at the start of a ticket".
  Verdict: stands — assumed: When a landing is due, itm_36fda1047a7d open
- **A2** A move is: a lander deck write that changes a landing (`Resolving`, `Land again`, `Needs attention:`, the report post) or a deck landing event (`landed`, `NOT landed`) on a due gate2 of its repo. Waits, reads and `pilot lander` reads are not. Trade-off: a long local resolve with no deck write could hit 55 min mid-hunk; the 15-min conflict clock makes that rare. Rejected: any tool call (waits would keep it alive for ever).
  Verdict: stands — fits the user's "55 mins after last move"; waits not counting keeps an idle lander from living on
- **A3** Stale landing worktree: the lander removes only its own run's, through `pilot lander <gate2> prune` (`pilot worktrees prune --run <slug>`) (question itm_e9cfa72998b3). Trade-off: a stale foreign kept dir still stops a landing and goes up as needs attention. Rejected: removing any `-land-` dir.
  Verdict: stands — assumed: Only its own, itm_e9cfa72998b3 open
- **A4** The lander record is persisted (`deck.json`, pid + startedAt), so a daemon restart adopts it and starts no second. Rejected: in memory, as the explorer.
  Verdict: stands
- **A5** The claim is the live lander record, not a `Resolving` reply; `landerDue` loses `claimed`. Rejected: keeping `claimed` (a dead lander blocks its successor).
  Verdict: stands — the stale claim is what would have stranded today's queued landings
- **A6** The context guard branches on `PILOT_LANDER=1`: at the hard mark, post a `crew-handoff` naming the gate2 in hand, then end the turn. Rejected: `agent_type` detection (unproven for `-p --agent`).
  Verdict: stands
- **A7** The pre-gate2 routes (QA's `integrate --trial` conflict, a standalone `pilot sync` conflict) stay pilot-spawned lander subagents; `agents/pilot.md` keeps `pilot:pilot-lander` in its Agent list (question itm_03ddf29873ec). Trade-off: the pilot still remembers one rare spawn. Rejected: the deck starting a lander with no signed gate2.
  Verdict: stands — assumed: Pilot keeps these two, itm_03ddf29873ec open
- **A8** One lander per repository (question itm_3296e3772ebe). Trade-off: two repos due, two processes. Rejected: one per deck.
  Verdict: stands — assumed: One per repository, itm_3296e3772ebe open
- **A9** Crash cap 3 moveless exits, then needs attention. Rejected: unbounded restart.

- **A11** Spec 8 argv order reworded to the built order (`--allowedTools <§5 L9 list> --permission-mode dontAsk`), flags and values unchanged: deck default on itm_294979adc007, not a press. Trade-off: none; the flag after the variadic list is what closes it, and S1 pins that order. Rejected: the spec's first order, which would break three pins outside the slices.
- **A12** The lander holds no `deck_status` (S10): since S6 (D3) the deck stamps the record `finished` when it fills the lander's closing report, the lander has no run id, and no instruction calls it. Assumed, not a press: the deck's 20-minute timer default "Drop deck_status" on itm_1e8f27769944; Gate 2 lists it under "Assumed, not pressed". Trade-off: a lander cannot stamp a record itself; none needs to. Rejected: keeping it allowed unused.
- **A13** A landing whose main step conflicts keeps `<checkout>-sync`; S9 adds it for Read, but no Edit rule covers it, so the lander ends `Needs attention:` there. Assumed by the co-pilot: no new allow rule, since L9 widens only by the pressed dir. Rejected: an `Edit(<checkout>-sync/**)` rule.

Red team (each slice's first behaviour walked against the base files):
  Verdict: stands
- red team: S2 half-built with the pilot's `lander due` still live would start two landers in one repo; L11 moves both removals into S2.
- red team: S2's skeleton runs today's lander definition under L9; its `pilot worktrees prune` and `SendMessage` are refused until S3 and S6. S2's run behaviour checks `landed` and the report, and its Misses names the refused prune.
- red team: the context guard's on-deck check needs a registered run (`context-size-guard.js:500-543`); with no pilot session (spec 7) the lander would get the off-deck text. S5 branches on `PILOT_LANDER` before that check.
- red team: S1 and S2 edit files #241 creates or changes (`explorer-summons.mjs`, `server-routes.mjs`, `inbox-alert.js`); neither starts before #241 is on `feat/standing-lander`.

## 7. Out of scope

- Subagent cache lifetime (itm_3ae4d030158b); its lander row drops, since the lander is no subagent.
- The pre-gate2 lander routes (A7); the land command itself (`scripts/land.mjs`); landing order and the deck's land queue.
- The Stop hook's successor rule (itm_70fd1fc9d460).

## 8. Slices

Width 3; longest stem 4

| S | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | The deck's agent start is one seam the explorer already uses | 8 | `deck/headless-start.mjs` (new), `deck/explorer-summons.mjs`, `deck/test/headless-start.test.mjs` (new) | – | typescript, security | [S1](slices/S1.md) |
| S2 | A Sign off press with no pilot session starts a lander that lands it | 1, 2, 7, 8, 9, 11 | `deck/lander.mjs` (new), `deck/store-landers.mjs` (new), `deck/server-routes.mjs`, `deck/landing.mjs`, `deck/landing-replies.mjs`, `deck/store-items.mjs`, `deck/run-look.mjs`, `hooks/inbox-alert.js`, `deck/test/lander-start.test.mjs` (new), `deck/test/lander-queue.test.mjs`, `deck/test/lander-one-press.test.mjs`, `deck/test/landing.test.mjs`, `hooks/test/inbox.test.js` | S1 (`startHeadless`) | typescript, security | [S2](slices/S2.md) |
| S3 | The lander's git runs only in the kept worktree the deck names | 8 | `scripts/lander.mjs` (new), `bin/pilot.mjs`, `scripts/test/lander-ops.test.mjs` (new) | – | typescript, security | [S3](slices/S3.md) |
| S4 | The lander ends 55 min after its last move, and a restart never makes two | 3, 10 | `deck/lander.mjs`, `deck/server-wait.mjs`, `deck/server-tools.mjs`, `deck/daemon.mjs`, `deck/test/lander-idle.test.mjs` (new) | S2 (`deck/lander.mjs`) | typescript, security | [S4](slices/S4.md) |
| S5 | At its context limit the lander hands off to a fresh one | 4 | `hooks/context-size-guard.js`, `hooks/lib/guard-advice.js`, `hooks/test/context-guard-lander.test.js` (new), `bin/pilot.mjs`, `deck/session.mjs`, `hooks/stop-gate.js`, `hooks/test/stop-gate-lander.test.js` (new), `deck/test/headless-start.test.mjs`, `deck/test/start-session.test.mjs` | S2 (`PILOT_LANDER`, `landerBrief`) | typescript, security | [S5](slices/S5.md) |
| S6 | A Sonnet lander lands the queue and says only landed or needs attention | 2, 5, 6 | `agents/pilot-lander.md`, `deck/store-items.mjs`, `deck/test/lander-attention.test.mjs` (new), `scripts/test/lander-wording.test.mjs`, `docs/adr/0285-standing-lander.md` (new), `docs/adr/0150-the-crews-model-is-chosen-per-role-and-per-slice.md`, `docs/adr/0161-the-lander-owns-every-merge.md`, `GLOSSARY.md`, `deck/closing-report.mjs`, `deck/client.mjs`, `deck/tools.mjs`, `deck/test/human-steps-fill.test.mjs`, `deck/test/client-lander-repo.test.mjs` (new), `scripts/test/crew-toolsearch.test.mjs`, `scripts/test/crew-waits.test.mjs`, `scripts/test/suite-at-landing-wording.test.mjs` | S2 (`deck/store-items.mjs`), S3 (`pilot lander` ops), S4 (lander `deck_wait`) | typescript, security | [S6](slices/S6.md) |
| S7 | The pilot no longer spawns a lander for a landing | 5 | `agents/pilot.md`, `skills/pilot-concluding/SKILL.md`, `hooks/handoff-mod.mjs`, `hooks/test/handoff-mod.test.js` | S2 (`run-look.mjs` `firstPrompt`) | typescript, security | [S7](slices/S7.md) |
| S8 | *(added)* `pilot ps` lists the deck-started lander with its argv | 1, 7, 8 | `deck/procs.mjs`, `deck/test/procs.test.mjs`, `deck/test/gc.test.mjs` | S2 (the lander's argv) | typescript | [S8](slices/S8.md) |
| S9 | *(added)* The lander reaches its kept conflict worktree, and only that one | 2, 8 | `deck/headless-start.mjs`, `deck/lander.mjs`, `agents/pilot-lander.md`, `deck/test/lander-add-dir.test.mjs` (new), `deck/test/headless-start.test.mjs`, `docs/adr/0285-standing-lander.md` | S6 (`agents/pilot-lander.md`) | typescript, security | [S9](slices/S9.md) |
| S10 | *(added)* The lander holds no deck_status | 8 | `deck/lander.mjs`, `agents/pilot-lander.md`, `deck/test/lander-start.test.mjs`, `scripts/test/lander-wording.test.mjs`, `docs/design/standing-lander/architecture.md`, `docs/design/standing-lander/slices/S6.md`, `docs/adr/0285-standing-lander.md` | S9 (`deck/lander.mjs`, `agents/pilot-lander.md`) | typescript | [S10](slices/S10.md) |

Overlaps with work in flight: S1 builds on steps-thread-explorer (#241, `deck/explorer-summons.mjs`, `deck/server-routes.mjs`, `deck/store-items.mjs`, `hooks/inbox-alert.js`); S2 touches `deck/landing.mjs` beside land-pulls-main (#232, `scripts/land.mjs`, no shared file); S3's `gate` op calls `pilot test`, beside gate-tooling's `scripts/gate.mjs` (no shared file; its Windows spawn ceiling: S2-S4 tests stub every spawn); leaner-runs edits `rules/orchestration.md` and other agents, not `agents/pilot.md` or `pilot-lander.md`; itm_3ae4d030158b would add a frontmatter key to `agents/pilot-lander.md` (S6's file); itm_70fd1fc9d460 is the Stop hook, not `context-size-guard.js`.

## 9. Acceptance evidence

On this machine, a scratch deck (temp `PILOT_DECK_DIR`, own port) and a scratch remote; never a real landing:

1. Close every pilot session; press Sign off on a scratch gate2: one `claude` process starts (`pilot ps`), the gate2 reads `landed`, the report posts (spec 1, 7).
2. Press two more: the same pid lands both in order; one with a pending check lands once the check reports (spec 2).
3. A scratch conflict the lander cannot read: one `Needs attention:` line in the pilot's wait (spec 5, 6).
4. A `git push` asked of the lander is denied; its argv in `pilot ps` matches §5 L9 (spec 8).
5. Restart the daemon mid-wait: still one lander (spec 10). Shortened idle clock (`PILOT_LANDER_IDLE_MS`, test-only): it ends, and the next press starts a fresh pid (spec 3).
6. A forced context hand-off (low mark in the scratch env): a successor pid with the crew-handoff id in its brief (spec 4).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | slice/standing-lander-s1 | – | pilot-standing-lander-s1 | – | 8 |
| S2 | planned | slice/standing-lander-s2 | – | pilot-standing-lander-s2 | S1 | 1, 2, 7, 8, 9, 11 |
| S3 | planned | slice/standing-lander-s3 | – | pilot-standing-lander-s3 | – | 8 |
| S4 | planned | slice/standing-lander-s4 | – | pilot-standing-lander-s4 | S2 | 3, 10 |
| S5 | planned | slice/standing-lander-s5 | – | pilot-standing-lander-s5 | S2 | 4 |
| S6 | planned | slice/standing-lander-s6 | – | pilot-standing-lander-s6 | S2, S3, S4 | 2, 5, 6 |
| S7 | planned | slice/standing-lander-s7 | – | pilot-standing-lander-s7 | S2 | 5 |
| S8 | added | slice/standing-lander-s8 | – | pilot-standing-lander-s8 | S2 | 1, 7, 8 |
| S9 | added | slice/standing-lander-s9 | – | pilot-standing-lander-s9 | S6 | 2, 8 |
| S10 | added | slice/standing-lander-s10 | – | pilot-standing-lander-s10 | S9 | 8 |
| feature | planned | feat/standing-lander | – | pilot-feat-standing-lander | S5, S6, S7 | 1-11 |
