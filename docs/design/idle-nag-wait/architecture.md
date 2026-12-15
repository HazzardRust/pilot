# idle-nag-wait: idle nag skips CI and gate waits

Ticket `itm_1ecf818dfd91` · base `feat/handoff-trace` (cdd453aa) · after idle-nag-grant (`itm_231c0288e29a`) lands · ADR 0269 (L5 of ADR 0193 stands)

## Overview

- **What changes**: While a test gate (`pilot integrate`, `pilot test`, `pilot sync`) or a `pilot checks --wait` runs in a repository, the deck counts that repository's crew as seen, so the idle nag stays quiet. The clock starts again when the command ends, or when it is killed.
- **Why**: Since 2026-11-26, 17 of 25 "Not idle" answers to the idle nag cite a CI wait or a running gate. The pilot or its build lane, running the command in the background, makes no tool call meanwhile, so the deck saw no crew.
- **What you'll notice**: No idle nag while CI or a gate is running. A ticket whose command ended and nobody picked up is still nagged 20 minutes later. A hung gate still nags after its 60-minute cap.
- **Can it be undone**: Two-way door. The hold lives in the deck's memory, and nothing is stored.

## 1. Problem

The deck nags the pilot as idle when no yellow crew has made a tool call for 20 minutes (`CREW_IDLE_MS`, ADR 0193). A
pilot (short path, `agents/pilot.md:431`) or co-pilot (`agents/pilot-co-pilot.md:45`) waiting on CI or on an integrate
gate runs the command with `run_in_background` and ends its turn. Heartbeats are `PostToolUse` (`hooks/hooks.json:88`),
so nothing reaches the deck while the command runs, and the nag fires on real work. The pilot answers "Not idle".

## 2. Spec

Lines 1-6 accepted by the pilot from the architect's findings; 2-4 are implied by line 1.

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | While a `pilot checks --wait` or a `runTests` gate runs in a repo, `crewSeenAt(repo)` reads now, so no idle nag fires. Once it ends, the nag comes 20 min after the end. | Deck test through `holdCrewSeen`: crew beat 25 min ago, hold open → 0 `Idle` lines over 60 min; released at R → 0 lines at R+20 min-1 ms, 1 at R+20 min. |
| 2 | *implied* A killed command stops counting at once. | Test: a child process holding through `holdCrew` is killed → the deck's hold is released within 2 s, and `crewSeenAt` is the release time. |
| 3 | *implied* A hold counts for a bounded time (A3). | Deck test: a hold open 61 min → `crewSeenAt` = start + cap. |
| 4 | *implied* With no deck, or one that refuses, the command runs as today. | Test: `holdCrew` against a closed port returns a release, throws nothing, and adds under 1 s. `pilot checks` prints the same Check line and exit. |
| 5 | practitioner: SRE alert-precision review, recounting the pages nobody needed from the raw log. "Not idle" answers citing a CI or gate wait go from 17 (2026-11-26..12-04) to 0. | In run: `SINCE=2026-11-26 UNTIL=2026-12-04 node docs/design/idle-nag-grant/recount.mjs …` prints `cites wait 17`. After landing (set later, A2): `SINCE=<install>` over ≥ 7 days prints `cites wait 0` beside its nag count. |
| 6 | ADR 0193 L5 stands, and the new ADR says why. | The ADR file: 1 paragraph saying a hold is observed from a live process's open request, never declared or stored; 0 lines of ADR 0193 changed. |

Line 1 cannot mean "the pilot counts as crew" here. The same waits are run by the pilot on the short path and by the
co-pilot on the full path, and neither emits a heartbeat while it waits. The command reports itself, whoever ran it.

## 3. Findings

- `deck/agents.mjs` (on S1 of idle-nag-grant, e16dd402): `crewSeen` map, `crewSeenAt(repo)`, `seeCrew(repo, now)`,
  `noteGrant`. Bounded by `MAX_AGENTS`, in memory, and an unseen repo reads `startedAt`.
- `deck/server-wait.mjs:523-546` `armIdle`: a fire that `noteIdle` refuses re-arms once `crewSeenAt` has moved (`:544`).
  A hold that reads now, and a release that moves the moment, re-arm with no edit there. The file is at 799 lines, under the 800 bar.
- `deck/store-tickets.mjs` `noteIdle`: refuses while `idle.at > now`, and `idle.at` = `crewSeenAt` + 20 min.
- `deck/server-routes.mjs:679` `/api/agents`: the pattern for the new write route (776 lines).
- `scripts/integrate.mjs:171` `runTests`: runs the gate by `spawnSync` (`:194`), blocking the event loop. It is shared by
  integrate (`:267`), `scripts/test-cli.mjs:104` and `scripts/sync.mjs:131`. The file is at 785 lines.
- `scripts/checks-cli.mjs:46` `main`: async poll loop. `bin/pilot.mjs` sets `process.exitCode`, never calls `exit`, so an open handle keeps it alive.
- `hooks/lib/deck-secret.js` `bearer()`, `deck/tools.mjs:68` `deckUrl()`: how a script reaches the deck (`scripts/handoff.mjs:78`).
- `docs/design/idle-nag-grant/recount.mjs` (S1): `UNTIL` env, near/later buckets, no lower bound, no wait column.
- The base is red only on `the repository's glossary is clean` (gh run 47482815472, all 3 OS). Nothing in this design touches it.

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| crew-seen (`deck/agents.mjs`) | `crewSeenAt(repo)`, `noteGrant(repo, now)`, `holdCrewSeen(cwd, now) → release` | heartbeat, grant and hold sources of the one moment | in-process |
| gate hold client (`scripts/crew-hold.mjs`, new) | `holdCrew(cwd) → release` | holder child spawn, deck URL and secret, fail-open | true external (deck HTTP), local-substitutable: a real deck on an ephemeral port |
| recount (`docs/design/idle-nag-grant/recount.mjs`) | CLI + `SINCE`/`UNTIL` env → one line | buckets, wait classifier | in-process |

Deletion test: `holdCrew` earns its keep, since without it two callers each spawn and wire a holder. `noteGrant` is a one-line
pass-through, but it is idle-nag-grant's new seam and is kept. No fold slice.

## 4. Ubiquitous language

- **gate hold**: an open `POST /api/crew-hold` request from a running gate or CI wait. While it is open, the crew counts as seen.
- **holder**: the child process `holdCrew` spawns to keep a gate hold open while its parent blocks in `spawnSync`.
- **hold cap**: the longest a gate hold counts (A3).
- **cites wait**: a later "Not idle" answer matching the recount's wait pattern.

None is lasting, so nothing goes to `GLOSSARY.md` (whose test is the base's red).

## 5. Locked decisions

- **L1** A gate hold is an HTTP request the holder keeps open, and the deck releases it on the request's `close`.
  Death of the holder or its parent closes it. Rejected: periodic beats, which cannot run inside `runTests`' `spawnSync`;
  a lease with an expiry, which counts a killed command as busy until the lease runs out.
- **L2** The hold is a child process (`node scripts/crew-hold.mjs --hold`), spawned unref'd with stdin piped from the parent,
  and it exits on stdin end. `child_process.spawn` creates the process synchronously, so the hold opens even while the
  parent blocks. Rejected: an in-process `http.request`, which never connects before `spawnSync` returns (red team).
- **L3** `crewSeenAt(repo)` is the later of the last seen moment and, for an open hold, `min(now, start + cap)`. A release
  calls `seeCrew(repo, min(now, start + cap))`. `server-wait.mjs` is not edited. Rejected: a held flag read by
  `idleYellowOf`, which changes its signature and three callers.
- **L4** Holds are per repository through `repoOf`, the grain heartbeats use, and capped at `MAX_AGENTS` open holds.
  Writing one needs the deck secret, like `/api/agents`.
- **L5** Fail-open: any client error (no deck, refusal, deck restart) ends the holder silently, and the command's output and exit are unchanged.
- **L6** ADR 0193 L5 stands: liveness is still observed, never the stored `live` flag. A gate hold is observed from a live process, as idle-nag-grant L3 added grants without amending it.
- **L7** Grilling depth is the default, forks (itm_104d2abc9077). The user did not answer and the deck's timer closed it, so it is assumed.
  Only the forks were asked (A1-A3), and B1, the held request, was taken without a question. Rejected: a full walk of the tree with the user.

## 6. Assumed decisions

- **A1** *assumed*, posted itm_9f64ce9e9da0. The hold sits in `runTests`, so every gate run counts (integrate, `pilot test`,
  `pilot sync`), plus `pilot checks --wait`. Tradeoff: any gate in the repo, even one for another ticket, quiets the nag while it runs.
  Rejected: integrate only, which needs a flag through `runTests` and leaves implementer gate waits nagging (itm_02b157d11b64).
  No answer: the deck closed the thread on the default "Every gate run (integrate, pilot test, pilot sync) + CI wait" after 20 min.
  Verdict: stands — closed on the deck's timer with the default, unanswered by the user; per-repo grain matches crew heartbeats today, and no queued ticket changes runTests
- **A2** *assumed*, posted itm_241965f6c67c. Spec 5's after-bar is `SINCE=<install>` over ≥ 7 days. Tradeoff: it is checked a week
  after landing, not at Gate 2. Rejected: the next 3 CI-waiting runs, which needs run-to-nag matching.
  No answer: the deck closed the thread on the default "7 days from install" after 20 min (the thread's title said spec 2; the bar is spec 5's).
  Verdict: stands — closed on the deck's timer with the default, unanswered by the user; the after-bar is checked 7 days after landing, so Gate 2 lists it as not yet shown
- **A3** *assumed*, posted itm_d7172e68463a. The hold cap is 60 min, matching `pilot checks --wait`'s max. Tradeoff: a real gate over 60 min
  gets one nag at 80 min. Rejected: no cap, which lets a hung suite hide a dead co-pilot.
  No answer: the deck closed the thread on the default "60 min cap" after 20 min.
  Verdict: stands — closed on the deck's timer with the default, unanswered by the user; the cap matches pilot checks --wait's own 60 min and keeps a hung suite from hiding a dead co-pilot

## 7. Out of scope

Who counts as crew (`isYellowCrew`), `CREW_IDLE_MS`, the idle line's text, a co-pilot's own long foreground calls (bounded at 10 min by the Bash tool),
idle-nag-grant's near-grant cause, and the base's glossary red.

## 8. Slices

Width 2; longest stem 1. Both slices start only after idle-nag-grant has landed on the base (`seeCrew` in `deck/agents.mjs`, `recount.mjs`).
The ticket was sized at 1 slice. It is 2, because S1 alone is about 220 lines and S2 shares no file with it.

| Slice | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- |
| S1 A running gate or CI wait keeps the idle nag quiet | 1, 2, 3, 4, 6 | `deck/agents.mjs`, `deck/server-routes.mjs`, `scripts/crew-hold.mjs` (new), `scripts/integrate.mjs`, `scripts/checks-cli.mjs`, `deck/test/idle-hold.test.mjs` (new), `docs/adr/0269-idle-nag-wait.md` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |
| S2 The recount counts wait-citing answers from a start date | 5 | `docs/design/idle-nag-grant/recount.mjs` | – | `pilot:typescript-reviewer` | [S2](slices/S2.md) |

red team: I walked S1's behaviour 1 against `integrate.mjs:191-194`. An `http.request` opened in `runTests` is queued on the
event loop, which `spawnSync` blocks, so the deck would see the hold only after the gate ended. Changed: the holder is a
child process (L2). Second, `bin/pilot.mjs` sets `exitCode` and does not call exit, so a referenced child or socket would hang
`pilot checks`. S1 prohibits it and behaviour 4 times the return. Third, `armIdle`'s refusal path (`server-wait.mjs:544`)
re-arms on a moved moment, so a hold reading `now` re-arms every 20 min, not in a spin. S1 does not touch that file (799 lines).
Fourth, the wait pattern was checked by hand against the 2026-11-26..12-04 answers: 17 later rows match. "Gate 1 signed" rows are near-grant and fall outside the bucket.

## 9. Acceptance evidence

1. On a scratch deck, a `pilot checks --wait` over a held yellow ticket whose crew was last seen 25 min ago gives no `Idle` line while it runs. One line comes 20 min after it ends.
2. Killing a running `pilot test` releases the hold, and the nag follows 20 min later.
3. `pilot checks` with the deck stopped prints its usual line.
4. The recount prints `cites wait 17` for 2026-11-26..12-04, and `cites wait 0` a week after install (A2).
5. The ADR says why L5 stands.

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1, 2, 3, 4, 6 |
| S2 | planned | – | – | – | – | 5 |
| idle-nag-wait | planned | feat/idle-nag-wait | – | – | S1, S2 | 1-6 |
