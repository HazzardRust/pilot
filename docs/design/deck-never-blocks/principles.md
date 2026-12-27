# Principles review of deck-never-blocks at 78e5d8b31c0af744a9e4b3bae2ce22b20e8ba1a3

Principles review of deck-never-blocks at 78e5d8b3: 6 findings, 4 nits. The largest: a closing report still holds the deck 2.1 to 2.9 s, longer than before the feature.

## 1. The case against

| id | case it is not needed | what the system does with less | verdict | evidence | net |
|---|---|---|---|---|---|
| L1 | async git instead of workers | rewrites checks the CLI shares | needed | spec 2, "same rules" | 0 |
| L2 | one fixed job table | same jobs, one more file | needed | spec 2: every job needs a name; two literals is the smallest form | 0 |
| L3 | off main for everyone | a CLI reads every run as live | needed | spec 1 covers the daemon only | 0 |
| L4 | answer from old rows | a reused pid is remembered as live | needed | spec 1 "unremembered" | 0 |
| L5 | the worker reads its own list | a second list read, pages wait on it | needed | E3 | 0 |
| L6 | no limit on the read | a hung PowerShell means no verdict ever | needed | E1 | 0 |
| L7 | one pass that always waits | reads the list every 60 s, due landers wait | needed | spec 1, E6 | 0 |
| L8 | sweep everything after the read | a press mid-read reads interrupted | needed | E4 | 0 |
| L9 | trust the first look | closes under a request | needed | E5 | 0 |
| L10 | no ask compared | a gate judged on old facts | needed | spec 2 "as it stands when stored", E8 | 0 |
| L11 | refuse a post with no reads | about 10 test files change | needed | spec 2 "same rules" | 0 |
| L12 | store `running` after the recreate | two landings at once | needed | E13, E15 | 0 |
| L13 | settle at the limit | `was killed` in place of `timed out` | needed | E16 | 0 |
| L14 | no list, move both calls too | two more jobs, no test list | needed | spec 2 "outside the list of 2" | 0 |
| A1 | where QA runs | – | needed | no built line | 0 |
| A2 | hold the first page | keeps the freeze | needed | spec 1, E2 | 0 |
| A3 | no bar | any call could stay on main | needed | spec 2 "under 100 ms" | 0 |
| A4 | read on every press | a list read per press | needed | E6 | 0 |
| S1 | – | the live check freezes the start | needed | spec 1 | 0 |
| S2 | – | the timers freeze the deck | needed | spec 1 | 0 |
| S3 | the report's facts are checked three times | the same checks off the shared snapshot | **simplify** | closing-report.mjs:269, 277, 281 (F1) | 0 |
| S4 | – | a recreate holds main for up to 60 s a step | needed | spec 2, E13 | 0 |
| S5 | a profile would do | nobody is named when it happens | needed | spec 3 | 0 |
| S6 | review would catch it | a new call slips in | needed | specs 2 and 4 | 0 |

| surface | whole surface | look-for it fails | findings | net |
|---|---|---|---|---|
| `offMain`, `readTable`, `stopTree` | off-main jobs | one decision in several modules | F4, N1 | -2 |
| `isLive`, `judgeOffMain`, verdicts | liveness, re-exported by runs.mjs | none | – | 0 |
| `gateAsk`, `readGate`, `gateReads`, `foundFor` | `callTool` and `deck_post` | repeated work; one rule in two homes | F1, F6 | -1 |
| `held`, `within` on the store writes | store modules | least surprise: one name, two contracts | F2 | 0 |
| `startLanding`, `watch`, `recreate`, `adoptLandings` | landing.mjs | none beyond F2 | – | 0 |
| `mark`, `held`, `tick`, `markRequest` | hold-log and deck.log | none; a test catches a route with no name | – | 0 |
| `holdWrites`, `writeTurn` | every HTTP body | its stated promise is false | F3 | 0 |
| lander, idle and stalled-wait timers | daemon.mjs | none | N3 | +2 |
| `bench-deck --log`, `seedCopy` | bench CLI | none | – | 0 |
| internal group (test library, comments, docs) | – | citations with no source | F5, N2, N4 | +6 |

- **Strongest argument:** child processes were half of the freeze. The other half is main parsing the whole store again for each step. S8 and S13 to S15 cut that call by call, and the closing report was missed.
- **What I would have built:** one store function that reads once, takes several changes and writes once. `held` and `within` are now threaded through about a dozen signatures instead.
- **What could go:** no whole module.

## 2. Verdict
6 findings, 4 nits. All the findings together add about 7 lines; the nits remove about 2. No fix is near the 150-line limit.

## 3. Tools

| check | command | result | runtime |
|---|---|---|---|
| Install | `npm ci` | not run: my brief to the runner said install nothing | – |
| Coverage | `pilot evidence --dir W --base origin/hazzardrust-pilot` | `Diff coverage: 44% (1300 of 2930 changed lines)` | not timed |
| Mutation | same run | `Diff mutation: 1 killed of 7 mutants (1 survived, 5 timed out, 0 unviable, 139 left over budget)` | same run |
| Complexity | eslint, limit 10 | 66 errors in 24 files; most of the list was cut, so new and old are not separated | not timed |
| Duplication | jscpd | 38 clones, 1.45% of lines | not timed |
| Dead code | knip, no install | partial, 1000 "unused files"; I checked the main new exports by grep and each has a caller | not timed |
| Dependency shape | madge | 7 cycles, 1 of them new (F4) | not timed |

- **Coverage is weak evidence here.** 125 of the 201 selected test files did not run (budget), and 3 were red outside the gate's environment, gate-reads.test.mjs among them. I claim no uncovered line.
- **Mutation is close to no evidence:** 139 mutants were never tried.
- **Survivor:** `deck/lander.mjs:220 if (held('press:lander', () => ensure(repo)).started) → if (!(…))`. Dropped by reading, not by a run: press-read-once.test.mjs:451 asserts `['lander']`, which that mutant would fail.

## 4. Findings

| # | surface | severity | principle | where | evidence | symptom | minimal fix | net |
|---|---|---|---|---|---|---|---|---|
| F1 | gate reads | finding | efficiency | closing-report.mjs:269, 277, 281, 308, 313 | see below | cognitive load | use `deckSnapshot()` at those 5 places | 0 |
| F2 | store writes | finding | readability | store-items.mjs:491, 576; store-runs.mjs:615; closing-report.mjs:231; against store-items.mjs:467, 536; land-child.mjs:45 | `held` means "the caller writes" in `noteDeck`, `noteLanding`, `resolveItem`, `closeLanded`, `noteLaneFilled`, but "already read, I write" in `writeLanding`, `beginLanding`, `settleLanding`, `queueLanding`, `holdLanding`. `resolveItem` passes an empty function as its writer. hold-log exports a third `held` | unknown unknowns: the wrong guess loses a write or writes early, with no error | rename the "caller writes" group, e.g. `unwritten` | 0 |
| F3 | write line | finding | maintainability | write-line.mjs:5, README.md:180, server-wait.mjs:218 | "Reads never ask", "while reads go on". Every JSON body takes a turn, so `deck_read` and `deck_wait` wait too, up to 2.5 s; the hooks' client gives up at 1.5 s. I timed `writeTurn` itself: 410 ms behind a 400 ms warm-up | unknown unknowns | say "every request with a body waits, reads included" | 0 |
| F4 | off-main | finding | modularity | recut.mjs:169, off-main.mjs:12 | new cycle `store-core > recut > off-main > store-core`, hidden by an `import()` inside `driftOf` | change amplification | move `DeckRefusal` to its own small file, re-export it from store-core, import `offMain` normally. Not a removal: the class needs a home below the store | +2 |
| F5 | internal | finding | maintainability | architecture.md §8 and §10, ADR `paths` and Consequences | code in 8 files cites deck-never-blocks S8, S13, S14 or S15; §8 stops at S6. The ADR never says writes wait for the warm-up, and omits write-line.mjs | unknown unknowns | §8 rows for the later slices the code cites, one ADR consequence, one path. Not a removal: run.json is the only record | +6 |
| F6 | gate reads | finding | minimalism (one home per rule) | gate-reads.mjs:51, store-items.mjs:178 | "a gate2's base is the newest record naming its ticket" is now written out twice | change amplification: change one and a gate is judged on another base | one shared helper | -1 |
| N1 | off-main | nit | minimalism | liveness.mjs:127-131, lander.mjs:437-441, landing.mjs:411-415 and 442-445 | four places date the rows by the question; only two refuse rows over 60 s late | change amplification | `readTable` answers `{ rows, askedAt }` and refuses late rows | -4 |
| N2 | internal | nit | depth | test/lib/sync-calls.mjs:208 | `asked === 3` counts how often `holdIdle` reads its clock; one read fewer and the timers step hangs until its 60 s limit | change amplification | resolve on the recorded list read | 0 |
| N3 | timers | nit | performance | daemon.mjs, `closeLandedAtStart` and `noticeExported` | your open question: yes, both can go behind the warm-up. No clash with L8: one touches only `landed` gate2s, the other posts a question. By reading, not timed | – | run both after `warmed`, before the archive pass | +2 |
| N4 | internal | nit | readability | server-routes.mjs and server-wait.mjs comments | unrelated comments re-wrapped to stay under the 799-line bar | – | leave | 0 |

**F1 in numbers.** I posted a bodiless closing report on a copy of the 7.3 MB store, with two runs of 3 posts on each tree and one run of 3 with the fix:

| tree | reads before the git job | store write (one unbroken hold) | store parses in the write |
|---|---|---|---|
| base | – | 1776-1943 ms | 10 |
| this branch | 345-527 ms | 2138-2899 ms | 13 |
| with the 5-line fix | 2-3 ms | 1264-1328 ms | 6 |

- **Cause:** `fillOf` parses the store 3 times and now runs 3 times per post.
- **The fix is not enough for spec 4:** about 1.3 s is still over its 1 s. The rest is a chain of separate reads and writes in one post; joining them is a larger change I did not size.
- **Tests:** the same 146 report-related tests gave 136 pass and 10 fail with and without the fix. Those 10 fail under bare `node --test`, so run `gate.mjs --cost` on the real change.
- S3 B8 measured only a gate1 and a gate2, so this never showed.

## 5. Friction
- The evidence run took about 30 minutes and tried 7 of 146 mutants.
- Bare `node --test` gives false reds, so the evidence tool counts gate-reads.test.mjs as red.
- The 799-line bar shaped the code: re-wrapped comments, and store-items.mjs:178 is one very long line.
- Temp holds about 19,680 `pilot-deck-*` folders.

## 6. Pushback on the brief
- **"The store's size and shape belong to other tickets" is right, but how often one post parses it belongs here.** F1 is inside S3's own title. Without it, Gate 2 would say posting a closing report never freezes the deck, and it does.
- **S7 to S15 needed slice files.** Without an Interface block I could not check `held`, `within` or `writeTurn` against an agreed shape, and F2 and F3 are both there.

The review worktree and my store copies are removed.
