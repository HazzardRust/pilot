# Rushed pins of 12-05 re-measured

Ticket `itm_92aa4b1932ba` · slug `pins-remeasured` · base `hazzardrust-pilot` (assumed, A1) · branch `feat/pins-remeasured`

## Overview

- **What changes**: four test limits loosened in a hurry on 5 December are measured and set again from data. Two dropped glossary words come back.
- **Why**: the limits were moved to get work landed, so they may now hide real slowdowns.
- **What you'll notice**: no change in use; the test suite stops failing on a busy machine and a slow deck no longer cuts a session's start short.
- **Can it be undone**: two-way door; a revert restores each limit, and only the plugin's own tests and its start-up step are touched.

## 1. Problem

"Last night we had to rush some fixes to get stuff back up and running, we need to look at the blast radius and what changes we might need to scale back." On 2026-12-05/06 four guards were loosened or documented around to unblock signed landings, none measured: the suite's spawn and git ceilings, the glossary term count, the session-start lane's 5 s hook budget, and the "under 50 ms" credential-scan timing tests.

## 2. Spec

| # | Behaviour | Evidence | Bar |
|---|---|---|---|
| 1a | The +36 spawns / +11 git of 2026-12-05 are attributed to the test files that cause them. | `spawns.md`: per-file spawn table from `gate --cost` at `a1ab4e76` (CI's 13137) and `fc146bd8` (13173), both on this machine. *practitioner: performance engineer — compare like with like, one machine.* | Every file whose count differs is a row; the residual no row explains ≤ the 1b range. |
| 1b | Run-to-run drift is measured and its source named. | `spawns.md`: 5 full runs on one sha, per-file min/max. *practitioner: performance engineer — find the varying file, not only the spread.* | 5 runs quoted; each file whose count varies named with its range. |
| 1c | The ceilings are set from 1b's runs with a stated margin. | The dated line in `scripts/gate.mjs` cites 1a and 1b. | Ceiling = 5-run max + range + Windows-CI delta 9 / 6 (A4); all 5 runs under it. |
| 2 | The glossary terms "Plain question" and "Press set" are restored and the count pin follows them. | Glossary test diff; `added` log rows; `npm test` green. | 117 terms, pin 117; `glossary-log.mjs check` exit 0. |
| 3 | The session-start lane ends inside its 5 s hook budget even when the deck comes up late and answers slowly. | A test on a fake deck that listens at 2.9 s and answers each call in 1.4 s; 20 timed process runs quoted. *practitioner: SRE — budget the worst path, not the median.* | In-process: lane done ≤ 4.5 s after process start; 20 process runs: max < 5.0 s; a claimed hand-off still delivered. |
| 3c (added) | The slow-path lane test holds on a loaded machine: a claimed hand-off is delivered, an unclaimed one stays open. | 50 runs of `node --test hooks/test/lane-deadline.test.js` beside a full `npm test`, count quoted. | 50 of 50 pass. |
| 3b | On a healthy deck the lane says exactly what it says today. | Existing `hooks/test/session-handoff-*.test.js` green, unchanged. | 0 assertions edited. |
| 4 | The credential-scan speed tests catch a quadratic slowdown without depending on the machine's speed. | A scaling test: each shape timed at 32 KiB and 128 KiB, min of 5; red on a deliberately quadratic scanner. *practitioner: performance engineer — min-of-k and a growth ratio, not wall clock.* | Every shape's ratio < 8 (linear ~4, quadratic ~16); quadratic fixture fails; 50 of 50 runs of the file pass with every core busy. |

Spec 1a-1c, 2, 4 are the user's draft as sharpened and accepted by main; 3 and 3b assumed (A2).

## 3. Findings

**What this run inherits.** `pilot base` named `feat/handoff-trace` (cdd453aa, parked red at Gate 2). None of the nine rushed commits (9b3e9202 45676186 058d4100 30a74149 de9d6463 023b6dfc 74aaa869 3a9a6176 6256776e) is on it; all are on `hazzardrust-pilot` (60573486), which `feat/handoff-trace` is 142 behind. So this run is cut from `hazzardrust-pilot` (A1) and inherits nothing from handoff-trace. **Overlap with spec 2:** handoff-trace's red glossary pin is the same pin: it adds four terms (Reason code, Held row, One-shot read, Slow read) with the pin left at 115 (119 terms). Whichever lands second moves the pin by the other's count; this run does not take handoff-trace's terms.

**Spawn ceilings** (`scripts/gate.mjs:104-109` on the base): 13250 / 11800 since de9d6463. `scripts/count-spawns.mjs` names each spawn's owning test file; `gate --cost` (`scripts/test-cost.mjs` `costTable`) prints a per-file spawn table. `a1ab4e76` and `fc146bd8` differ by the merge of `hazzardrust-pilot` aeb845f9; the +36 compared CI windows with this machine, so it mixes machine delta (9/6 recorded) with merged tests. Drift +2..+5 on unchanged code (13178, 13181).

**Glossary** (`scripts/test/glossary.test.mjs:63`, `GLOSSARY.md`, `GLOSSARY-LOG.md`): 3a9a6176 dropped both terms because "a check's fix may not edit the test that names it". Both are live: `deck/gate-holds.mjs`, `deck/store-items.mjs`, `agents/pilot.md`, ADR 0255. `glossary-log.mjs checkLog` already reconciles logged terms with the glossary; the literal pin alone guards terms older than the log (36 `added` rows vs 115 terms).

**Lane budget** (`hooks/session-handoff.js:537-560`, `hooks/lib/deck-wait.js`, `hooks/lib/deck.js:38`, `hooks/hooks.json:55`, ADR 0256): `whileRefused` waits up to 3 s, then `deck_read`, `record`, `runs`, `resolve` each carry `REQUEST_TIMEOUT_MS` 1500. Worst path ~3 + 4 x 1.5 = 9 s against a 5 s host timeout; 6256776e priced only 6 s. A host kill after `claim` loses the hand-off (`deliver`'s comment: "the one loss this whole lane" guards). `deck/run-look.mjs:391` (the mod) already gives each attempt a deadline and is not changed. Fake-deck pattern: `hooks/test/deck-client.test.js` (`createServer`, `PILOT_DECK_PORT`).

**Credential timing** (`deck/test/classifier-log.test.mjs:218-265`): ~40 shapes of 64 KiB each asserted `< 50 ms` wall clock; failed at 52.6 ms (local load) and 115.8 ms (macos-latest) on untouched code. The two shapes found quadratic in S13 took ~1 s at 64 KiB. The curl probes (`:274-`) bound at 1 s and have not flaked: out of scope.

### Seams

| Seam | Interface | Folded behind it | Category |
|---|---|---|---|
| `hooks/lib/deck.js` request | `setDeadline(atMs)`, every `request` timeout clamped to it | nothing; one clamp added | local-substitutable (fake deck on a port) |
| `hooks/lib/deck-wait.js` | `whileRefused(attempt, { boundMs })`, unchanged | — | in-process |
| `deck/test/scaling.mjs` (new) | `growthRatio(fn, make, { sizes, runs })` | the ~40 inline timings | in-process |
| `scripts/test-cost.mjs` | `costTable`, read only | — | in-process |
| `scripts/glossary.mjs` / `glossary-log.mjs` | `parseGlossary`, `checkLog`, unchanged | — | in-process |

Deletion test: `whileRefused` keeps its place (two callers); `deck.js` request is the one place every deck call passes, so the deadline lives there, not in each caller. No fold slice.

## 4. Ubiquitous language

- **Drift range**: max minus min of a full-suite spawn count over 5 runs on one sha.
- **Attribution residual**: the part of a spawn delta no per-file row explains.
- **Lane deadline**: the moment, 4.5 s after the lane's process start, past which no deck call waits.
- **Growth ratio**: a scan's min-of-5 time at 128 KiB over its time at 32 KiB.

Run-local; none goes to `GLOSSARY.md` (it would move the pin S1 sets).

## 5. Locked decisions

- **L1** Spawn attribution compares two shas on one machine, never CI against local. Rejected: reusing CI's 13137, which mixes the machine delta in.
- **L2** The ceilings stay two literal constants with a dated line (the file's pattern). Rejected: a computed ceiling from a stored baseline file, a new mechanism for one number.
- **L3** "Plain question" and "Press set" are restored, not retired: both name live code and ADR 0255. Rejected: logging them retired.
- **L4** One process-wide lane deadline in `deck.js`: the lane sets it at process start + 4.5 s, every request's timeout is clamped to what is left, `whileRefused`'s bound too; past it a call fails at once with `ETIMEDOUT` and the lane delivers what it has. Rejected: a lower `REQUEST_TIMEOUT_MS` for all hooks (changes every hook); a per-call budget in each caller (four places to forget).
- **L5** The credential tests assert a growth ratio < 8 between 32 KiB and 128 KiB, min of 5 timings each. Rejected: raising 50 ms (still machine-bound, and loosens the guard); retries (hide a real stall pattern, double the time); skipping on CI.
- **L6** S4 measures last, after S2 and S3, so the ceilings count their tests.
- The run's ADR is `docs/adr/0263-pins-remeasured.md` (cited ADR 0263), amending ADR 0256's consequences on the budget.

## 6. Assumed decisions

- **A1** Base is `hazzardrust-pilot`, not `feat/handoff-trace`. Default because every rushed commit lives there; trades away stacking on handoff-trace (whose glossary overlap then lands as a pin conflict for whichever lands second). Rejected: cutting from handoff-trace and merging pilot in at S1. (main's question to the user.)
  Verdict: stands — assumed: hazzardrust-pilot, itm_5278021b0acf open
- **A2** Spec 3 is the worst path (late deck, slow answers), not a 20-run median on a healthy deck. Trades a harder test for a real bound. (main's question to the user.)
  Verdict: stands — assumed: Worst case, slow deck, itm_be2e644c29fe open
- **A3** The glossary pin stays a literal, set to 117. Trades: every run that adds a term still edits the pin, the collision that caused 3a9a6176. Rejected: deriving the count from the log (log covers 36 of 115 terms and caps at 200 rows).
  Verdict: stands — assumed: literal 117, itm_4b9461049725 open
- **A4** Ceiling margin = drift range + Windows-CI delta 9 / 6 over the 5-run max. Trades: drift stays, sized and named, not removed. Rejected: making the drifting tests deterministic and pinning exact (size unknown until 1b names them; a follow-up ticket).
  Verdict: stands — assumed: range + 9/6, itm_3f6353238680 open
- **A5** Spec 3 is met by the lane deadline (L4), not by raising the hook's 5 s timeout. Trades: on the worst path the lane may deliver a hand-off without its record/runs extras. Rejected: `timeout: 10` in `hooks.json`, which makes every dead-deck start wait longer.
  Verdict: stands — assumed: lane deadline, itm_a9b242d6c483 open

## 7. Out of scope

- Fixing the drifting tests (A4); the curl probes' 1 s bounds; the mod's start wait (`deck/run-look.mjs`); handoff-trace's four terms and its other reds; any other SessionStart hook's budget.
- A regression 1a finds (a file whose spawns grew without cause) is not fixed here: it goes to main as an added spec line.

## 8. Slices

Width 3; longest stem 2

| Slice | Title | Spec | Files owned | After | Reviewers | File |
|---|---|---|---|---|---|---|
| S1 | The two dropped glossary terms are back and the pin counts them | 2 | `GLOSSARY.md`, `GLOSSARY-LOG.md`, `scripts/test/glossary.test.mjs` | – | `pilot:typescript-reviewer` | [S1](slices/S1.md) |
| S2 | A late, slow deck no longer pushes the session-start lane past 5 s | 3, 3b | `hooks/lib/deck.js`, `hooks/session-handoff.js`, `hooks/test/lane-deadline.test.js`, `docs/design/pins-remeasured/lane-timing.mjs`, `docs/adr/0263-pins-remeasured.md` | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S2](slices/S2.md) |
| S3 | The credential-scan speed tests check growth, not wall clock | 4 | `deck/test/scaling.mjs`, `deck/test/scaling.test.mjs`, `deck/test/classifier-log.test.mjs`, `docs/design/pins-remeasured/load-runs.mjs` | – | `pilot:typescript-reviewer` | [S3](slices/S3.md) |
| S4 | The spawn growth is attributed and the ceilings set from five measured runs | 1a, 1b, 1c | `scripts/gate.mjs`, `docs/design/pins-remeasured/spawns.md`, `docs/design/pins-remeasured/spawn-diff.mjs` | S2 (the suite count includes `lane-deadline.test.js`), S3 (the suite count includes `scaling.test.mjs`) | `pilot:typescript-reviewer` | [S4](slices/S4.md) |

Walking skeleton: S1, the thinnest end-to-end change (a guard restored and the gate green over it). S2 and S3 run beside it; S4 measures the final suite.

**Red team** (each slice's first behaviour walked against the files):
- red team: S3's 64 KiB vs 16 KiB pair would time a linear scan at well under 1 ms, where timer noise can push the ratio past 8; sizes moved to 32 / 128 KiB.
- red team: S2's deadline is module state in `deck.js`; the hook tests `require` the lane in one process, so a deadline left set breaks the next test. `setDeadline(undefined)` clears it, and S2's test resets it.
- red team: S4 cut parallel to S2/S3 would set ceilings the next integrate breaks if their tests spawn; L6, after S2 and S3.
- red team: S4's old-sha suite (`a1ab4e76`) runs the hook tests against a deck port; the home-store guard and `PILOT_DECK_PORT` scratch decks already isolate it, nothing changed.
- red team: no seam is half-built by two slices: the deadline is S2's alone, `growthRatio` S3's alone.

## 9. Acceptance evidence

1. `spawns.md` read: the per-file before/after table, the five runs, the named drifting files (1a, 1b).
2. `scripts/gate.mjs`'s new dated line and ceilings; `npm test` green under them (1c).
3. `GLOSSARY.md` holds both terms; `node scripts/glossary-log.mjs check` exit 0 (2).
4. `node docs/design/pins-remeasured/lane-timing.mjs` prints 20 times and their max under 5.0 s (3).
5. `node docs/design/pins-remeasured/load-runs.mjs` prints `50/50 pass` with every core busy; the quadratic fixture red (4).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
|---|---|---|---|---|---|---|
| S1 | planned | – | – | – | – | 2 |
| S2 | planned | – | – | – | – | 3, 3b |
| S3 | planned | – | – | – | – | 4 |
| S4 | planned | – | – | – | S2, S3 | 1a, 1b, 1c |
| pins-remeasured | planned | `feat/pins-remeasured` | – | – | S1-S4 | 1-4 |
