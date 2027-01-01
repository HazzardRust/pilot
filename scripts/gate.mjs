/**
 * The pilot's own gate (process-gc spec 5, 7; L7, L8): `npm test`, `npm run test:quiet` and
 * `npm run coverage` run `node scripts/gate.mjs <flags>`. It takes a gate slot (a full run, or a selection past `TURN_FILES`; a smaller one takes none but names one), then runs
 * `node --test` no wider than `MAX_CONCURRENCY` files at once, each child's heap capped at
 * `CHILD_HEAP_MB`, with the caller's flags after the caps; it frees the slot red or green and
 * exits with the suite's status. The suite inherits `PILOT_GATE_SLOT`, so a test that starts
 * another gate takes no second slot. Around the suite it takes a census (spec 3; L9, L16): a
 * pilot-owned process from this checkout that the suite started and left running makes it red.
 * It counts every process the suite starts, grandchildren included (spec 6; L10, L16), prints
 * `spawns <total> (node <n>, git <g>, other <o>)`, and warns above `SPAWN_CEILING` or `GIT_CEILING`, never red for it (merge-rules). Before
 * all of that it rebuilds the ledgers (main-never-red spec 1) and is red, the suite unrun, on a stale one.
 * Given `homeStore` (home-store-guard; the CLI entry passes it), it stats that file before the suite
 * and after the census, and is red naming it when it changed with no live deck up.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { syntaxErrors } from './check-syntax.mjs';
import { withoutPushCheck } from '../hooks/push-check.js';
import { spawnCount } from './count-spawns.mjs';
import { hostPlatform, onSearchPath } from '../hooks/lib/platform.js';
import { deckPidNow, stopper } from '../deck/gc.mjs';
import { isClaude, pilotProcesses, processTable } from '../deck/procs.mjs';
import { takeSlot } from './gate-slots.mjs';
import { LEGACY_PILOT } from './pilot-branch.mjs';
import { rebuildLedgers } from './ledgers.mjs';
import { RUNE_TARGET_MAX, boundTarget, holdBuild, runeTargetDir, staleRoot } from './rune-target.mjs';
import { CARGO_DEFERRED, CARGO_MISSING, FULL_TRIGGERS, TEST_GLOB, scopeLine, selectTests } from './select-tests.mjs';
import { costTable } from './test-cost.mjs';

export const MAX_CONCURRENCY = 4;
export const CHILD_HEAP_MB = 512;
/** The most test files a selection runs without taking the machine's turn (test-turns spec 1). */
export const TURN_FILES = 200;
/** How long the census waits for a leftover to end by itself, and again after the gate stops it. */
const GRACE_MS = 10_000;
const POLL_MS = 1_000;
/**
 * The most processes a full suite starts before the gate warns (L16; a warning since merge-rules, so no change has to
 * raise it). The dated lines are its measurements.
 * 2026-10-13, S9: 12315 spawns (node 228, git 11406, other 681) on Windows, Node 26.1.
 * 2026-10-13, fix round: 12317 (node 665, git 11477, other 175), async spawns now named; ceiling kept.
 * 2026-10-16, git-light-tests S6: 8959 (node 674, git 8113, other 172), the larger of two runs; builders run once per key.
 * 2026-10-18, lander S6: 9912 (node 715, git 9014, other 183) on Windows; the lander feature's fixture tests.
 * 2026-10-19, suite-at-landing S10: 10922 (node 732, git 9985, other 205) on Windows; the replay test's fixture merges.
 * 2026-10-19, suite-at-landing fix round: 10995 (node 732, git 10055, other 208) on Windows; about 10% headroom restored.
 * 2026-11-19, coverage-cell S1: 12107 (node 788, git 11060, other 259) on Windows; diff-coverage's fixture repo and CLI runs, 19 spawns; base was at 12088.
 * 2026-11-19, audit-f14 S2: 12224 (node 775, git 11188, other 261) on Windows; the base-main and lineage-base fixture repos.
 * 2026-11-20, recut-decision S2: 12141 (node 781, git 11101, other 259) on Windows; the replan fixture's plan commits.
 * 2026-11-20, audit-f14 principles round: 13813 (node 788, git 12749, other 276) on Windows; the whole feature's fixture
 *   tests, this round's landing retry, stacked and unlanded restack fixtures among them.
 * 2026-11-24, cheap-suite S10: 13571 (node 831, git 12472, other 268) on Windows, Node 26, under two other
 *   full suites; the acceptance run in docs/design/cheap-suite/cost-after.txt, ceiling 13571 + 10%.
 * 2026-11-26, land-batching S7: 12815 (node 848, git 11676, other 291) on Windows, Node 26, product cut only (S1-S5, S8, S9);
 *   it missed the 11,000 / 10,000 bars, so both ceilings are this run's own numbers (docs/design/land-batching/cost-after.txt);
 *   S6 was to lower them to the signed ones.
 * 2026-11-25: CI windows-latest on ef9ee6c, the highest runner (local 12815 / 11676): 12823 (node 848, git 11682, other 293).
 * 2026-11-26, land-batching S6: the fixture helpers it owns fold 2 git per seeded origin and its own test adds 32, while
 *   the rest of the fixture git is in test bodies, so the bars are still missed. Its local run, the same machine as S7's,
 *   read 12807 (node 848, git 11668, other 291) (docs/design/land-batching/cost-after.txt), 8 under S7's 12815 / 11676.
 *   CI's windows-latest read S7's tip ef9ee6c at 12823 (node 848, git 11682, other 293), the highest of the runners
 *   (ubuntu and macOS passed under 12815 / 11676); less the same 8 that is 12815 / 11674, and the ceilings are that
 *   highest count (A5: the CI count, itm_470ec6f7a434).
 * 2026-11-26, land-batching S6 on the base 6e1806b (user-pilot-branch, pr-overview landed): their added tests read
 *   13589 (node 850, git 12447, other 292) locally (docs/design/land-batching/cost-after.txt); the ceilings are that
 *   plus the Windows-CI delta above (8 spawns / 6 git), 13597 / 12453: the measured bars (itm_9ac7a84014e9).
 * 2026-11-27, test-body-git S13 (itm_fa71edea84e2): the fixture git folded out of the test bodies. SPAWN_CEILING is the
 *   measured 11083 on the highest runner (CI windows-latest, Gate run 45907856887 on cd15ab4: `spawns 11083 (node 843, git
 *   9947, other 293)`; local 11074 + Windows delta 9; later local runs on S13's tip read 11074, 11074 and 11079, so the count moves by a few between runs);
 *   GIT_CEILING 10000 is the signed bar. No headroom. L7 and spec line 1 of test-body-git moved on that decision (docs/design/test-body-git/cost-after.txt).
 * 2026-11-27, prebuilt-rune: CI windows-latest, Gate run 45953779329 on f5713db: `spawns 11084 (node 845, git 9947, other 292)`;
 *   SPAWN_CEILING re-pinned to that 11084, exact (assumed by the deck's default, itm_8b82a8c0fff2). GIT_CEILING unchanged.
 * 2026-11-27, prebuilt-rune: CI windows-latest, Gate run 45959300810 on c2cb913: `spawns 11085 (node 845, git 9947, other 293)`;
 *   "other" read 292 then 293 on the same code. SPAWN_CEILING re-pinned to 11085, exact (the user's decision, itm_abcdde7d29e5).
 * 2026-11-27, prune-worktrees drift merge on 5c326bd: 14110 (node 853, git 12962, other 295) locally; S1-S4 fixture
 *   tests (worktree-remove, worktrees-tagged, worktrees-landed, integrate-prune); plus the Windows-CI delta 8/6, 14118 / 12968.
 * 2026-11-27, prune-worktrees S5: 14189 (node 853, git 13041, other 295) locally + Windows-CI delta 9/6; temporary,
 *   folded back by the fixture slice. 14198 / 13047.
 * 2026-11-27, prune-worktrees S7 on S5: 14292 (node 853, git 13144, other 295) locally + Windows-CI delta 9/6; temporary, folded back by the fixture slice
 * 2026-11-27, prune-worktrees S8 on S7: spawns 14580 (node 853, git 13432, other 295) locally + Windows-CI delta 9/6; temporary, folded back by the fixture slice
 * 2026-11-27, prune-worktrees S10 on S6 (0061fc1): spawns 14166 (node 853, git 13018, other 295) locally + Windows-CI delta 9/6,
 *   14175 / 13024; temporary, still over the base bars 13597 / 12453, which the user decides.
 * 2026-11-27, prune-worktrees fix round: 14252 (node 853, git 13103, other 296) on the integrate merge with feat 8c4a18d; the four defect tests' fixture git; temporary until S11 (itm_1b18772998c1).
 * 2026-11-27, prune-worktrees drift merge on 71991cb: 11753 (node 843, git 10616, other 294) locally + Windows-CI delta 9/6; temporary until S11 and the final exact pins; worktrees.test.mjs MERGED gains raced and gone (gone last, for its HEAD~1) and the gone test drops --unset-upstream, the fix round's two tests on test-body-git's fixture.
 * 2026-11-27, prune-worktrees S11 (one porcelain parser, one path-equality export): 11753 (node 843, git 10616, other 294) locally, unchanged by the removal; final exact pins, the Windows-CI delta 9/6 and no other headroom: 11762 / 10622 (itm_cc4171bdb60c).
 * 2026-11-27, prune-worktrees drift merge on 74b3604: 11749 (node 845, git 10610, other 294) locally + Windows-CI delta 9/6; the final exact pins (itm_abcdde7d29e5); deck/doctor.mjs takes norm and parseWorktrees from worktree-remove.mjs (QA B2), which keeps it under facades' 800 bar after prebuilt-rune's +17.
 * 2026-11-27, tested-once drift merge on 5336235: CI windows-latest, Gate run 45992689173: spawns 11769 (node 845, git 10627, other 297); S3's select-scope fixture tests on prune-worktrees' exact pins; temporary until tested-once's last slice re-pins.
 * 2026-11-27, tested-once S1 on dc9ddd4: 11857 (node 845, git 10713, other 299) locally + Windows-CI delta 9/6, 11866 / 10719; the test ledger's +62 git (test-ledger.test.mjs on the shared fixture, 54; a ledger row per runTests, 5 git) after the fold; temporary until tested-once's last slice re-pins.
 * 2026-11-27, classifier-env drift merge on 0146ce6: 11746 (node 845, git 10607, other 294) locally + Windows-CI delta 9/6; the final exact pins, 11755 / 10613 (itm_abcdde7d29e5).
 * 2026-11-27, prune-run-trees S1: 11915 (node 845, git 10776, other 294) locally + Windows-CI delta 9/6, 11924 / 10782; the new
 *   worktrees-run-trees fixtures (folded, 84 git) and the not-landed prune's run-tree read in every landing; temporary until S2 re-pins.
 * 2026-11-28, prune-run-trees S2: 11891 (node 845, git 10752, other 294) locally + Windows-CI delta 9/6, 11900 / 10758; runTrees reads the tags from the main checkout's .git and the known runs from the landing's view, the final pins.
 * 2026-11-28, remote-run-branches S1: 11810 (node 845, git 10670, other 295) locally + Windows-CI delta 9/6, 11819 / 10676; land-prune +44 (one landing on the leftovers fixture), branches +15 (deleteMerged's local-ref read), land-tail-spawns +1; temporary until S2 re-pins.
 * 2026-11-28, remote-run-branches S2: 11823 (node 845, git 10683, other 295) locally + Windows-CI delta 9/6, 11832 / 10689; branches +13 (one prune --slug on the none fixture, grown by the sweep's branches); the final exact pins.
 * 2026-11-28, remote-run-branches landing merge on 27fae97: 11968 (node 845, git 10828, other 295) locally + Windows-CI delta 9/6, 11977 / 10834; both features' tests, the final exact pins.
 * 2026-11-28, tested-once drift merge on 27fae97: 11996 (node 845, git 10852, other 299) locally + Windows-CI delta 9/6, 12005 / 10858; tested-once's S1-S3 on classifier-env's and prune-run-trees' exact pins (+101 / +94 over the base 11900 / 10758); temporary until tested-once's last slice re-pins.
 * 2026-11-28, tested-once drift merge on 8ff2d9a: 12070 (node 845, git 10925, other 300) locally + Windows-CI delta 9/6, 12079 / 10931; temporary until tested-once's last slice re-pins.
 * 2026-11-28, tested-once S4 on 2d1c7c8: 12222 (node 845, git 11067, other 310) locally + Windows-CI delta 9/6, 12231 / 11073; S4's CI-reuse tests (test-cli-reuse) on S1, S3, S5, S6 and three base drift merges; S4's pins, superseded by S2's below.
 * 2026-11-28, tested-once S2 on a0b2e86: 12666 (node 845, git 11472, other 349) locally + Windows-CI delta 9/6, 12675 / 11478; S2's integrate-reuse (nine scratch-origin integrates, 390), the cargo-mark tests and QA's cargo-only reuse on S4's pins; S2's pins, superseded by the fix round's below.
 * 2026-11-28, tested-once fix round on 3c7734b: 12664 (node 844, git 11471, other 349) locally + Windows-CI delta 9/6, 12673 / 11477; QA's cargo-only reuse and its test gone, one tree read on integrate's miss path, one overflow test.
 * 2026-11-29, no-main-cut S5 on 8918750: 12674 (node 845, git 11484, other 345) locally + Windows-CI delta 9/6, 12683 / 11490; S5's real-name and edges fixtures in worktrees-run-trees (two scratch origins, eight trees).
 * 2026-12-02, fundamentalist-evidence S1 on 48882f8: +63 / +51 over the line above, 12746 / 11541, measured as evidence.test.mjs's own count (63: node 8, git 51, other 4) under `node scripts/gate.mjs <file>`; diff-coverage.test.mjs is unchanged at 19. Not a full-suite measurement.
 * 2026-12-02, fundamentalist-evidence S2+S6 on c682acf: +348 / +179 over the line above, 13094 / 11720, measured as evidence-mutation.test.mjs's own count (345: node 111, git 176, other 58) and evidence.test.mjs's growth from 63 to 66 (git 51 to 54) under `node scripts/gate.mjs <file>`; windows-latest CI counted 12831 on this tip. Not a full-suite measurement.
 * 2026-12-03, rune-polish fix round on 7a8840ec: 13094 (node 1011, git 11662, other 421) locally + Windows-CI delta 9/6, 13103 / 11668; rune-pin.test.mjs's own count is 8 (node 8, git 0, other 0) under `node scripts/gate.mjs <file>`; the landing gate read 13100 (git 11668) on feat 7d3b16be, so GIT_CEILING 11720 stands.
 * 2026-12-03, opportunity-analyst S1-S6 (+S4) integrate on 24bf60ee: 13108 (node 1011, git 11676, other 421) locally + Windows-CI delta 9/6, 13117 / 11682; the feature's tests on rune-polish's pin; GIT_CEILING 11720 stands.
 * 2026-12-05, evidence-trailers S1-S2 on b0f06f4: CI windows-latest, Gate run 47488721148: `spawns 13136 (node 1019, git 11692, other 425)`, +19 / +10 over the line above
 *   (record-trailers.test.mjs and integrate-record-trailers.test.mjs; ubuntu 12983, macOS 12985); SPAWN_CEILING re-pinned to that 13136, exact; GIT_CEILING 11720 stands.
 * 2026-12-05, evidence-trailers on a1ab4e7: CI windows-latest read `spawns 13137` on two runs, one over the line above; SPAWN_CEILING re-pinned to 13137, exact.
 * 2026-12-05, evidence-trailers landing gate on fc146bd8 (hazzardrust-pilot aeb845f9 already merged in), this machine: `spawns 13173 (node 1019, git 11731, other 423)`,
 *   +36 / +11 over the pins, 5973 pass, 0 fail; growth over CI's 13137 unexplained. Both re-pinned to that reading (itm_e4160ff64855, the deck's default after 20 min, assumed).
 * 2026-12-05, gate1-over-plain-questions S3 on 74363ed7: `spawns 13176 (node 1019, git 11734, other 423)` at integrate, +3 / +3 over the line above; gate1-supersede.test.mjs and ticket-state.test.mjs each measure 0 under `node scripts/gate.mjs <file>`, so the +3 git is not theirs and is unattributed; both re-pinned to that reading, exact.
 * 2026-12-06, analyst-proposal-shape landing gate on merge 23597d77 (hazzardrust-pilot d4e27341 merged in), this machine: `spawns 13181`, git 11737, 6013 pass, 0 fail; idle-nag-grant's landing read 13178 / 11736 on 2026-12-05; the feature's tests run in-process and add no spawns, so the +2 to +5 is run-to-run drift over exact pins. Both re-pinned with about 0.5% headroom, 13250 / 11800, so drift no longer blocks a landing (itm_95a1d0efbdbb, the deck's default after 20 min, assumed); the unexplained +36 of 2026-12-05 is still open.
 * 2026-12-07, pins-remeasured S4 on 01cd9dfa, this machine: five runs read 13217-13222 (git 11775-11778); the ceilings are max + range + Windows-CI delta, 13222+5+9 / 11778+3+6 (A4). The +36 was CI against this machine on the same tests (a1ab4e76 13212, fc146bd8 13215, residual 0); drift is doctor-defender.test.mjs (git) and gate-census.test.mjs (other). Both tables: docs/design/pins-remeasured/spawns.md.
 * 2026-12-07, pins-remeasured S4 on merge 841d8593 (feat 799e240f: base 4b5b83b8, S5, S6), this machine: five runs read 13239 (git 11777), range 0;
 *   the ceilings are 13239+0+9 / 11777+0+6 (A4). The +20 over 01cd9dfa is the base's tests, residual 0: 22 new Rune deck tests' scratch-deck node (+15),
 *   start-text.test.mjs (+3), install.test.mjs (+2). Table: docs/design/pins-remeasured/spawns.md.
 * 2026-12-07, pins-remeasured principles round: the range is taken over all ten measured runs (01cd9dfa's five, range 5 / 3, and 841d8593's five),
 *   so the ceilings are 13239+5+9 / 11777+3+6 (A4).
 * 2026-12-08, bypass-opt-in S1 on eda115b7 (feat d051adcd merged in), this machine: one full run read `spawns 13287 (node 1040, git 11824, other 423)`,
 *   +34 / +38 over the 13253 / 11786 pins. bypass.test.mjs (17, all git) and start-bypass.test.mjs (24, all git) measure 41 under `node scripts/gate.mjs <file>`,
 *   which accounts for the growth. They are git init plus the code's own rev-parse calls, so a shared fixture would not cut most of them.
 *   The ceilings are 13287+5+9 / 11824+3+6, taking the range 5 / 3 of the ten runs above (A4).
 * 2026-12-08, bypass-opt-in S2 on e11bcad2 (feat a7b4e362 merged in), this machine: one full run read `spawns 13317 (node 1040, git 11854, other 423)`,
 *   +30 over the 13287 / 11824 S1 pins. bypass-off.test.mjs (19, all git) and doctor-bypass.test.mjs (11, all git) measure 30 under `node scripts/gate.mjs <file>`,
 *   which accounts for the growth (git init plus the code's own rev-parse calls).
 *   The ceilings are 13317+5+9 / 11854+3+6, the same rule as the S1 line.
 * 2026-12-08, bypass-discoverable S4 on 51136882 (S1-S3 integrated), this machine: four full runs read `spawns 13533 (node 1048, git 12061, other 424)`, 13533 (git 12061), 13536 (git 12064, other 424), 13536 (git 12064), range 3 / 3 so the file's 5 / 3 stands;
 *   the ceilings are 13536+5+9 / 12064+3+6 (A4).
 * 2026-12-08, land-again-kept S1 on merge 22d86ff7 (feat a1caa0da merged in), this machine: one full run read `spawns 13439 (node 1048, git 11966, other 425)`,
 *   6181 pass, 0 fail, +108 / +103 over the 13331 / 11863 pins. land-checks-record.test.mjs is the slice's, 110 (git 109, other 1) under
 *   `node scripts/gate.mjs <file>` at 8de78884; the rest is the base's growth since e11bcad2, unattributed here.
 *   The ceilings are 13439+5+9 / 11966+3+6, the same rule as the S1 line.
 * 2026-12-08, land-again-kept S2 on 0fb083e9, this machine: one full run read `spawns 13666 (node 1048, git 12191, other 427)`,
 *   6198 pass, 0 fail, +227 / +225 over S1's measured 13439 / 11966. land-conflict.test.mjs with sync-resume.test.mjs measure
 *   603 (git 596) under `node scripts/gate.mjs <files>`, 373 (git 368) at 0fb083e9: +230 / +228, the four new land and sync fixtures.
 *   The ceilings are 13666+5+9 / 12191+3+6, the same rule as the S1 line.
 * 2026-12-08, land-again-kept S3, this machine, S2's code, same tests: four full runs read spawns 13666, 13665, 13668, 13677 and git 12191, 12190, 12193, 12202
 *   (the landing gate read 13677 / 12202, red over the S2 pins). The ceilings are max + range + Windows-CI delta, 13677+12+9 / 12202+12+6 (A4).
 * 2026-12-08, land-again-kept landing merge onto ff7a5302 (bypass-discoverable landed), both features' tests together: bypass-discoverable's measured max
 *   13536 / 12064 plus land-again-kept's own files as measured above, 110 / 109 (land-checks-record) and 230 / 228 (land and sync fixtures), is 13876 / 12401.
 *   The ceilings are 13876+12+9 / 12401+12+6, land-again-kept S3's range of 12 (A4).
 * 2026-12-13, gate-tooling S7 on 9391601 (feat gate-tooling's S1-S3), this machine: two full runs read `spawns 14302 (node 1057, git 12793, other 452)` both, 6300 pass, 0 fail, range 0;
 *   CI windows-latest read `spawns 13941 (node 1057, git 12449, other 435)` on 3e505bc9 (run 49037805098), red over the 13897 / 12419 pins; the Windows-CI delta stays the recorded 9 / 6.
 *   The ceilings are 14302+12+9 / 12793+12+6, the standing range of 12 (A4) over a measured range of 0.
 * 2026-12-13, land-pulls-main S3 on f7987322 (feat, hazzardrust-pilot a5741938 merged in), this machine: one full run read `spawns 14267 (node 1049, git 12779, other 439)`,
 *   6270 pass, 0 fail, +370 / +360 over the 13897 / 12419 pins; CI ubuntu read 13984 (git 12611) on the same tip (Gate run 48982869897), red over them.
 *   The feature's own tests under `node scripts/gate.mjs <file>`: land-main.test.mjs 156 (git 150), land-main-conflict.test.mjs 161 (git 157), land-suite.test.mjs +18 over its pre-feature 145;
 *   each case builds its own scratch origin and clones, so a shared fixture would share state between tests and was not cut. The rest of the growth is the base's, unattributed.
 *   The ceilings are 14267+12+9 / 12779+12+6, land-again-kept S3's range of 12 (A4).
 * 2026-12-13, gate-tooling S8 on feat fc8fdca9 with hazzardrust-pilot e43b9d72 merged in, plus feat/gate-tooling-s4 6eafb90d (S3 and S4) merged on top, this machine: one full run read
 *   `spawns 14737 (node 1063, git 13212, other 462)`, 6344 pass; the one red, 'a run over either ceiling is red', was the 99999 placeholder pin under measurement, not a count.
 *   The ceilings are 14737+12+9 / 13212+12+6, the standing range of 12 (A4) and the recorded Windows-CI delta of 9 / 6 (S7).
 * 2026-12-13, gate-tooling land on merge c6191e32 (hazzardrust-pilot a4c46a55 with leaner-runs, feat a5807634), this machine: one full run read `spawns 14757 (node 1064, git 13231, other 462)`, 6389 pass, 0 fail; the ceilings are 14757+12+9 / 13231+12+6 (A4, S7).
 * 2026-12-14, code-review-overhaul S13 at 44e7735 on feat fe546242, this machine: one full run read `spawns 14785 (node 1064, git 13265, other 456)`, 6408 pass, 0 fail, over 14778 / 13249.
 *   Cause: the feature's own growth, QA's 0c811f7c (a `git worktree list` per reviewStats call and new review-stats tests); S13 adds 0 (its four test files read 36 / 35 at fe546242 and 44e7735).
 *   The ceilings are 14785+12+9 / 13265+12+6 (A4, S7; co-pilot of itm_ee39d944b58c).
 * 2026-12-14, code-review-overhaul S14 at cb675fcf on feat c5ba1ed3, this machine: one full run read `spawns 14831 (node 1064, git 13311, other 456)`, 6412 pass, 0 fail, +46 / +46 over S13's.
 *   Cause: S14's two resume tests in sync-resume.test.mjs (110 / 109 at c5ba1ed3, 154 / 153 at cb675fcf) and one `merge-base --is-ancestor` per chain level in `resume` (+2 across land-*.test.mjs).
 *   The ceilings are 14831+12+9 / 13311+12+6 (A4, S7; co-pilot of itm_ee39d944b58c).
 * 2026-12-14, code-review-overhaul QA at 3ea6db98 (S16, with base merge b6270a32), this machine: one full run read `spawns 14853 (node 1068, git 13329, other 456)`, 6489 pass, 0 fail, over 14852.
 *   Cause: b6270a32's standing-lander tests (lander-ops.test.mjs and the lander's land-* cases), measured after S14's pin.
 *   The ceilings are 14853+12+9 / 13329+12+6 (A4, S7; QA, finding Q5).
 * 2026-12-23, deck-media QA on merge 6122fd98 (hazzardrust-pilot 77986198 merged in), this machine: one full run read `spawns 14878 (node 1143, git 13279, other 456)`, 6857 pass, 0 fail, over 14874; git stays under 13347.
 *   Cause: the feature's Rust media tests, one scratch deck per test (media_chat 12, media_players 9, media_viewer 7, media_box 5, media_drop 1, media_post 1), and its Node tests (media-attach and media-bench, node 5, git 16).
 *   SPAWN_CEILING is 14878+12+9 (A4, S7; QA of itm_779d90aedb4c); GIT_CEILING is unchanged.
 * 2026-12-24, main 58e89d9d merged on hazzardrust-pilot be5a89f8 (7448e6ee), this machine: one full run read `spawns 14922 (node 1143, git 13316, other 463)`, 6859 pass, 0 fail, over 14899; git stays under 13347.
 *   Cause: main's install step (pilot.install, #292) and its integrate.test.mjs cases; the merge is the only change since the line above that starts more.
 *   SPAWN_CEILING is 14922+12+9 (A4); GIT_CEILING is unchanged.
 * 2026-12-23, deck-never-blocks S3 at eb0322ef on feat 7be80b13, this machine: one full run read `spawns 15059 (node 1153, git 13437, other 469)`, 6904 pass, 1 fail
 *   (daemon-rss.test.mjs, the idle memory limit, which S11 settles), over deck-media's 14878 above.
 *   Cause: the feature's new test files: gate-reads (S3, the git), timers-off-main, off-main, liveness (S1, S2) and landing-off-main (S4).
 *   The ceilings are 15059+12+9 / 13437+12+6 (A4, S7).
 * 2026-12-24, deck-never-blocks S15 at bffedcb2 merged on feat 07f13f28, this machine: one full run read `spawns 15088 (node 1159, git 13456, other 473)`, 6937 pass, 0 fail, over 15080 / 13455.
 *   Cause: S6's sync-calls-driven.test.mjs (35: git 24, node 6, other 5), not S15, whose tests start none; S6's integrate reused a selected run, so no full run had counted it.
 *   The ceilings are 15088+12+9 / 13456+12+6 (A4, S7).
 * 2026-12-24, deck-never-blocks landing merge with hazzardrust-pilot d373484b: sums of the two sides' readings, not a measurement.
 *   The feature's 15088 / 13456 plus main's growth over 14878 / 13279 (44 / 37).
 *   The ceilings are 15088+44+12+9 / 13456+37+12+6.
 * 2026-12-25, deck-in-memory S5 on S4: a sum, not a measurement. The full run at S4's integration read `spawns 15140`; S5's
 *   store-safety.test.mjs adds 14 (node 14, git 0, under `node scripts/gate.mjs <file>`): 12 writers killed and 2 that write at once.
 *   SPAWN_CEILING is 15140+14+12+9 (A4, S7); GIT_CEILING is unchanged.
 * 2026-12-25, deck-in-memory S6 on S5: a sum, not a measurement: 15175 plus 222 (node 222, git 0); GIT_CEILING is unchanged.
 *   Each daemon a test starts now starts one backup process: 148 in the Rust deck's tests, 74 over the 127 Node files that name a deck, store-takeover's 2 children among them.
 * 2026-12-25, deck-in-memory S9 on S10: a sum, not a measurement: 15397 plus S10's 4 and S9's 1 (one fixture file); GIT_CEILING is unchanged.
 * 2026-12-25, explorer-any-command S3 at e8b715be merged on feat cf0126b4, this machine: one full run read `spawns 15155 (node 1164, git 13494, other 497)`, 6966 pass, 0 fail, over 15153; git stays under 13511.
 *   Cause: not split by file; since the line above came status-line-tabs and this feature, whose platform-kill.test.js starts real Git Bash programs.
 *   SPAWN_CEILING is 15155+12+9 (A4, S7); GIT_CEILING is unchanged.
 * 2026-12-25, private-run-files S1: +434 / +428 over the line above, plan-home.test.mjs's own count (node 6, git 428) under `node scripts/gate.mjs <file>`.
 *   Not a full-suite measurement. A save is 4 to 8 gits, and the signed test makes 24 of them from 4 processes.
 * 2026-12-25, private-run-files S7: +212 / +212 over the line above, store-plans.test.mjs's own count (git 212) under `node scripts/gate.mjs <file>`.
 *   Not a full-suite measurement. An import is about 9 gits, and git writes the hostile histories.
 * 2026-12-24, self-right S4 on 5e759db3, this machine: one full run read `spawns 15320 (node 1164, git 13676, other 480)`, 7051 pass, 0 fail; git over 13639. The ceilings are 15320+94+12+9 / 13676+94+12+6 (A4, S7), the 94 S14's own git processes.
 * 2026-12-24, self-right QA, S14 (7afbd370) merged on ea2f50f4, this machine: one full run read `spawns 15449 (node 1169, git 13798, other 482)`, 7067 pass, 0 fail, over 15435 / 13788.
 *   Cause of the 129 / 122 over S4, by `--cost` on the 54 test files changed since or on this path: S14 115 / 115 (self-right-land 94, self-right-bar 20, self-right-start 1); the fix round's
 *   self-right-bar cases 12 / 11; hazzardrust-pilot 7e730129 5 / 0 (context-usage 4, usage 1); small-plan read 1 / 1 less. That is 131 / 125, and the 2 / 3 between it and the full runs have no cause shown.
 *   The bar's link checks (SEC6) then add 217 / 217, measured on those files before and after: self-right-bar 147, self-right-land 66, self-right-start 4.
 *   The ceilings are 15449+217+12+9 / 13798+217+12+6 (A4, S7): one full run plus a measured part, not a full run of the final tree.
 * 2026-12-25, self-right landing merge with hazzardrust-pilot b1bbfd0, this machine: one full run read `spawns 15699 (node 1169, git 14046, other 484)`, 7073 pass, 0 fail, over 15687 / 14033.
 *   The first full run of the final tree. The ceilings are 15699+12+9 / 14046+12+6 (A4, S7).
 * 2026-12-25, self-right merged with hazzardrust-pilot 3d8aa011 (d7fe7f3f), this machine: one full run read `spawns 15722 (node 1169, git 14046, other 507)`, 7084 pass, 1 fail (deck-events' count of deck lines, which both sides raised).
 *   The ceilings are 15722+12+9 / 14046+12+6 (A4, S7).
 * 2026-12-25, deck-in-memory merged with hazzardrust-pilot 88cc819a (c4b30d33), this machine: one full run read `spawns 15964 (node 1414, git 14043, other 507)`, 7236 pass, 0 fail, over 15743.
 *   Cause: the 241 the three deck-in-memory lines above add to 15722, which is 15963; the 1 left has no cause shown.
 *   The ceilings are 15964+12+9 / 14043+12+6 (A4, S7).
 * 2026-12-25, private-run-files S1 and S7 merged with hazzardrust-pilot 88cc819a, this machine: one full run read `spawns 16365 (node 1175, git 14683, other 507)`, 7105 pass, 0 fail, over 15743 / 14064; one Rust deck test (retry_reconnects) red, green alone.
 *   Cause: the 434 / 428 and 212 / 212 of plan-home and store-plans above. The ceilings are 16365+12+9 / 14683+12+6 (A4, S7).
 * 2026-12-25, private-run-files S8: +537 / +518 over the line above, each file's own count under `node scripts/gate.mjs <file>`: plan-move 371 / 371, plan-move-tree 66 / 47,
 *   and one git more a save, plan-home 434 to 519 and store-plans 212 to 227 (both all git, 85 and 15). Not a full-suite measurement.
 * 2026-12-25, private-run-files S2: +106 / +104 over the line above, gate1-private-plan.test.mjs's own count (git 104, other 2) under `node scripts/gate.mjs <file>`.
 *   Not a full-suite measurement.
 * 2026-12-25, private-run-files merged with hazzardrust-pilot 3aff3f84 (deck-in-memory): a sum, not a measurement. Each side's raise over their common 15743 / 14064:
 *   deck-in-memory 242 / 0 (its git reading fell by 3, which is no raise), private-run-files 1286 / 1259.
 * 2026-12-25, private-run-files S3, S5 and S10, built at once: +486 / +486 over the line above, each test file's own count, all git: S3 plan-edited 207,
 *   S5 feature-pr-private 250, S10 27 for its two files, and 2 that S2's note left out. A sum, not a full-suite measurement.
 * 2026-12-25, private-run-files S4: +203 / +201 over the line above, each test's own count under `node scripts/gate.mjs <file>`:
 *   private-run.test.mjs 193 / 192, and audit-spend-runs.test.mjs's new test 10 / 9. A sum, not a full-suite measurement.
 * 2026-12-25, private-run-files S4 merged on feat c5391f26, this machine: one full run read `spawns 17968 (node 1449, git 16009, other 510)`, 7308 pass, 0 fail, over 17960.
 *   Added for the slices that integrate after it, a sum of each test file's own count by `--cost` before and after, not a full run: S6 1564 / 1528 (its three new files 699 / 664,
 *   and 865 / 864 in 60 files whose pushes its personal-text check now reads), S9 0 / 0, S12 78 / 78 (store-plans 227 to 305).
 *   The ceilings are 17968+1564+78+12+9 / 16009+1528+78+12+6 (A4, S7).
 * 2026-12-26, private-run-files QA at 4b6af691, this machine: one full run read `spawns 19859 (node 1511, git 17837, other 511)`, 7367 pass, 1 fail, over 19631 / 17633.
 *   The red, shell-write-guard's 'a prefix, keyword, …', met the hook's 3 s git timeout under load and passes alone; it stopped at the first of 12 commands, so up to 11 git are not in the count.
 *   Cause: the review's fixes and their tests, each file's own count from 14a3a28c: personal 386 to 453, scratch-seed 26 to 94, push-personal 146 to 203, feature-pr-private 250 to 276,
 *   plan-move 371 to 377, private-run 200 to 202; store-plans fell 305 to 275. The ceilings are 19859+11+12+9 / 17837+11+12+6 (A4, S7).
 * 2026-12-26, private-run-files QA, spec 9's test: +93 / +91 over the line above, old-run.test.mjs's own count under `node scripts/gate.mjs <file>`. A sum, not a full-suite measurement.
 * 2026-12-26, build-in-layers S3 merged on feat db9448e1, this machine: one full run read `spawns 20065 (node 1513, git 18041, other 511)`, 7394 pass, 0 fail, over 19984 / 17957.
 *   Windows CI without S3, at db9448e1, read 20005 / 17977. The ceilings are 20065+12+9 / 18041+12+6 (A4, S7).
 * 2026-12-26, build-in-layers' review fix: +13 / +13 over the line above, run-compare.test.mjs's new test, all git, by `node scripts/gate.mjs <file>` before and after. A sum.
 * 2026-12-26, run-facts at b6a6d093, this machine: one full run read `spawns 20542 (node 1513, git 18521, other 508)`, 7432 pass, 0 fail, over 19984 / 17957.
 *   small.test.mjs was 381 of it, all git, and is 294 with its repositories seeded; facts.test.mjs is 26 and send-fact.test.mjs 4. The rest is land-checks-record's
 *   signed landing, build-in-layers' own tests (merged here before its re-pin) and drift, not told apart. The ceilings are 20542-87+12+9 / 18521-87+12+6 (A4, S7).
 * 2026-12-26, run-facts merged with build-in-layers' review fix: +13 / +13 over the line above, the fix's own count. A sum, not a full-suite measurement.
 */
export const SPAWN_CEILING = 20489;
/** The most git processes a full suite starts before the gate warns (land-batching S7, S6, test-body-git S13, prune-worktrees, prune-run-trees, remote-run-branches); see the dated lines above. */
export const GIT_CEILING = 18465;
/** The preload every node of the suite loads, so a grandchild's spawns count too. */
const COUNTER = pathToFileURL(fileURLToPath(new URL('./count-spawns.mjs', import.meta.url))).href;

/** The checkout this gate belongs to. */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// URLs, since `node --test` reads a Windows path's drive as a URL scheme.
const QUIET_REPORTER = new URL('./quiet-reporter.mjs', import.meta.url).href;
const COST_REPORTER = new URL('./test-cost.mjs', import.meta.url).href;

/**
 * `args` with the cost reporter writing to `file` (cheap-suite S1; L4): the caller's reporters keep
 * stdout, or the quiet one shows the run when the caller named none, so the cost lines never reach the screen.
 */
function costArgs(args, file) {
  const reporters = args.filter((arg) => arg.startsWith('--test-reporter=')).length || 1;
  const shown = args.some((arg) => arg.startsWith('--test-reporter=')) ? [] : [`--test-reporter=${QUIET_REPORTER}`];
  const destinations = args.filter((arg) => arg.startsWith('--test-reporter-destination=')).length;
  const unrouted = Array(Math.max(0, reporters - destinations)).fill('--test-reporter-destination=stdout');
  return [...args, ...shown, ...unrouted, `--test-reporter=${COST_REPORTER}`, `--test-reporter-destination=${file}`];
}

/** `text` with each glob metacharacter in a one-character class; `!` is special only before `(`, which is closed off. */
function escapeGlob(text) {
  return text.replace(/[[\]{}*?()]/g, '[$&]');
}

/**
 * The `node` argv: the caps first, then the caller's flags, then the files as absolute paths
 * under `root` (the caller's, or every test file). A flag's value goes in its `=` form.
 * `short`: the files are a merge selection's own `argv` and go as given (merge-rules L6).
 */
export function gateArgv(args, cores, root, { short = false } = {}) {
  const width = Math.min(MAX_CONCURRENCY, Math.max(1, Math.floor(cores / 2)));
  const flags = args.filter((arg) => arg.startsWith('-'));
  const files = args.filter((arg) => !arg.startsWith('-')).map((file) => (short ? file : path.resolve(root, file)));
  // `TEST_GLOB` made absolute, so the tree names its checkout (process-gc S3's seam).
  if (files.length === 0) files.push(path.join(escapeGlob(root), TEST_GLOB));
  return ['--test', '--test-timeout=60000', `--test-concurrency=${width}`, ...flags, ...files];
}

/**
 * `env` with every inherited heap cap in `NODE_OPTIONS` replaced by ours, and the slot held named
 * for the suite (none when `slot` is undefined); given `spawns`, the counter preloaded and writing there;
 * given `guard`, the home store the deck store refuses to write and the log it names each writer in (home-store-guard L4).
 */
export function gateEnv(given, slot, spawns, guard) {
  // The scope is this gate's own; a gate the suite starts under test runs wide (tested-once S1).
  // A push inside the suite goes to a throwaway remote, so it is not read for personal text (push-check A8).
  // The clock is the landing's (landing-fixes A13): a test that waits for a slot of its own never touches it.
  // The deck's marks on an agent it starts change what a client or hook does, so no test inherits them.
  const { PILOT_TEST_SCOPE: _scope, PILOT_CLOCK: _clock, PILOT_DECK_NO_RUN: _noRun, ...env } = withoutPushCheck(given);
  // An agent's marker is its own: a suite the lander or a self-right's agent starts is neither. Windows names have no case.
  for (const name of Object.keys(env)) if (['PILOT_LANDER', 'PILOT_SELF_RIGHT_AGENT'].includes(name.toUpperCase())) delete env[name];
  const cap = `--max-old-space-size=${CHILD_HEAP_MB}`;
  const options = [];
  const inherited = (env.NODE_OPTIONS ?? '').split(/\s+/).filter(Boolean);
  for (let i = 0; i < inherited.length; i++) {
    if (inherited[i] === '--max-old-space-size') i++;
    else if (!inherited[i].startsWith('--max-old-space-size=')) options.push(inherited[i]);
  }
  options.push(cap);
  const named = {
    // The suite's ~67 fixtures seed the legacy `pilot`; a test of the derivation unsets it (user-pilot-branch L7).
    PILOT_BRANCH: env.PILOT_BRANCH || LEGACY_PILOT,
    ...(slot === undefined ? {} : { PILOT_GATE_SLOT: String(slot) }),
    ...(guard === undefined ? {} : { PILOT_GATE_HOME_STORE: guard.store, PILOT_GATE_HOME_LOG: guard.log }),
  };
  if (spawns === undefined) return { ...env, NODE_OPTIONS: options.join(' '), ...named };
  options.push(`--import=${COUNTER}`);
  return { ...env, NODE_OPTIONS: options.join(' '), ...named, PILOT_GATE_SPAWNS: spawns };
}

/** `text` with forward slashes and no trailing one, lower-cased on Windows, whose paths ignore case. */
function comparable(text, platform) {
  const slashed = text.replaceAll('\\', '/').replace(/\/+$/, '');
  return platform === 'win32' ? slashed.toLowerCase() : slashed;
}

/** Whether `command` names a path under `cwd`: the checkout's path starts a word and a separator follows it. */
function namesPathUnder(command, cwd, platform) {
  const text = comparable(command, platform);
  const root = `${comparable(cwd, platform)}/`;
  for (let at = text.indexOf(root); at !== -1; at = text.indexOf(root, at + 1)) {
    if (at === 0 || /[\s"'=]/.test(text[at - 1])) return true;
  }
  return false;
}

/**
 * The pilot-owned processes under `cwd` in `after` and not in `before`, by pid and command, so a reused pid is new.
 * A keep-awake holder names no path: it is the suite's when the deck it watches is, or that deck is gone.
 */
export function leftovers(before, after, cwd, platform = hostPlatform()) {
  const was = new Set(before.map((p) => `${p.pid} ${p.command}`));
  const fresh = after.filter((p) => !was.has(`${p.pid} ${p.command}`));
  const left = fresh.filter((p) => namesPathUnder(p.command, cwd, platform));
  const decks = new Set(left.map((p) => p.pid));
  const holders = fresh.filter((p) => p.kind === 'holder' && !left.includes(p) && (decks.has(p.owner) || p.orphan === `deck ${p.owner} gone`));
  return [...left, ...holders];
}

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const firstLine = (err) => String(err?.message ?? err).split('\n')[0];
const named = (row) => `${row.pid} ${row.kind} ${row.command}`;

/**
 * Whether a live `claude` session above `row` reaches it other than through the gate (`self`): a
 * process that session started beside the suite, such as its `pilot wait` or a second gate here.
 * A suite process reaches the gate, or its chain breaks where a test that spawned it has exited.
 */
function besideGate(table, row, self) {
  const byPid = new Map(table.map((p) => [p.pid, p]));
  const seen = new Set([row.pid]);
  for (let up = byPid.get(row.ppid); up && !seen.has(up.pid); up = byPid.get(up.ppid)) {
    if (up.pid === self) return false;
    if (isClaude(up)) return true;
    seen.add(up.pid);
  }
  return false;
}

/**
 * After the suite (L16): polls every second through the grace until no leftover is alive, stops
 * what still is with gc's kill (L11), a test root by its tree, and polls through a second grace;
 * red only for a survivor. The user's deck, and what a session started beside the gate, are
 * neither stopped nor named. The last line is
 * `left running: none`, or there is one `left running: <pid> <kind> <command>` per survivor.
 */
export function census(before, { cwd, read = processTable, kill = stopper, deckPid = deckPidNow, self = process.pid, graceMs = GRACE_MS, pollMs = POLL_MS, sleep = pause, now = Date.now }) {
  const watch = (base) => {
    for (const end = now() + graceMs; ; sleep(pollMs)) {
      const table = read();
      const left = leftovers(base, pilotProcesses(table, {}), cwd).filter((row) => !besideGate(table, row, self));
      if (left.length === 0 || now() >= end) return { table, left };
    }
  };
  const first = watch(before);
  const deck = first.left.length ? deckPid() : undefined;
  // The user's deck and the holder it watches are neither stopped nor named.
  const users = (r) => r.pid === deck || (r.kind === 'holder' && r.owner === deck);
  const lines = [];
  // An unanswered probe cannot tell a leashless daemon, or its holder, from the user's deck: named, never stopped.
  // The set is taken before the loop, so a holder listed ahead of its deck is spared too.
  const leashless = (r) => r.kind === 'daemon' && !/\s--leash\s/.test(` ${r.command} `);
  const unsure = new Set(deck === undefined ? first.left.filter(leashless).map((r) => r.pid) : []);
  const stop = kill(first.table);
  for (const row of first.left.filter((r) => !users(r))) {
    try {
      if (unsure.has(row.pid) || (row.kind === 'holder' && unsure.has(row.owner))) {
        lines.push(`not stopped ${row.pid}: cannot tell it from the user's deck`);
        continue;
      }
      stop(row.pid, row.kind === 'test');
      lines.push(`stopped ${named(row)}`);
    } catch (err) {
      lines.push(`could not stop ${row.pid}: ${firstLine(err)}`);
    }
  }
  const survivors = lines.length ? watch([...before, ...first.left.filter(users)]).left : [];
  lines.push(...(survivors.length ? survivors.map((row) => `left running: ${named(row)}`) : ['left running: none']));
  return { red: survivors.length > 0, lines };
}

/**
 * The spawn line, and `warning: spawns over <ceiling>; most: <owner> <n>, …` when the count is above it,
 * naming the three test files that spent most (S12); the unowned `-` is the runner's, never named.
 */
function spawnLines(count, ceiling, gitCeiling) {
  const lines = [`spawns ${count.total} (node ${count.node}, git ${count.git}, other ${count.other})`];
  if (count.total > ceiling) {
    const most = [...count.owners]
      .filter(([owner]) => owner !== '-')
      .sort(([a, n], [b, m]) => m.total - n.total || (a < b ? -1 : 1))
      .slice(0, 3)
      .map(([owner, n]) => `${owner} ${n.total}`);
    lines.push(`warning: spawns over ${ceiling}${most.length ? `; most: ${most.join(', ')}` : ''}`);
  }
  if (count.git > gitCeiling) lines.push(`warning: git over ${gitCeiling}`);
  return lines;
}

/**
 * The cost table from the reporter's `file` and the spawn owners (cheap-suite S1), or nothing beside a
 * `cost:` line on stderr when it cannot be read: the table is a report, so the run's status stays the suite's.
 */
function costLines(file, owners) {
  try {
    return costTable(fs.readFileSync(file, 'utf8').split('\n'), owners);
  } catch (err) {
    process.stderr.write(`cost: no table (${firstLine(err)})\n`);
    return '';
  }
}

/**
 * Whether the ledgers under `cwd` were current (main-never-red spec 1; L1, L2): `ledgers` rebuilds
 * them and names the stale ones, each printed with the instruction to commit it; a throw is red too.
 */
function ledgersCurrent(ledgers, cwd) {
  let stale;
  try {
    stale = ledgers(cwd);
  } catch (err) {
    process.stderr.write(`ledgers: ${firstLine(err)}\n`);
    return false;
  }
  if (stale.length === 0) process.stdout.write('ledgers current\n');
  for (const rel of stale) process.stderr.write(`ledger stale: ${rel}, rebuilt; commit it\n`);
  return stale.length === 0;
}

/**
 * Whether every checked file under `cwd` parsed (audit-f6 spec 1-3; L1, L4): `syntax` returns the
 * faults, each printed on its own `syntax:` line; a throw is red too, so the check never passes by not running.
 */
function syntaxClean(syntax, cwd) {
  let result;
  try {
    result = syntax(cwd);
  } catch (err) {
    process.stderr.write(`syntax: could not check (${firstLine(err)})\n`);
    return false;
  }
  if (result === undefined) return true;
  for (const fault of result.errors) process.stderr.write(`syntax: ${fault.file}:${fault.line} ${fault.message}\n`);
  if (result.errors.length === 0) process.stdout.write(`syntax ok ${result.files} files in ${result.ms} ms\n`);
  return result.errors.length === 0;
}

/** The home store's stat (home-store-guard L2): absent is a state; a stat that fails otherwise throws, so the gate is never green by not looking. */
function storeStat(file) {
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  return stat ? { exists: true, mtimeMs: stat.mtimeMs, size: stat.size } : { exists: false };
}

/** The stats of the home store `file` and of its database's log, where every save goes (deck-in-memory S4), by path. */
const homeStats = (file) => Object.fromEntries([file, path.join(path.dirname(file), 'deck.db-wal')].map((name) => [name, storeStat(name)]));

/**
 * The home store's line after the suite (home-store-guard spec 2, 3; L3, A1), or undefined when its
 * stat is unchanged, the deck then unprobed. Changed with no live deck is red; with a deck up, or one
 * the probe cannot tell, the line names it and the status is the suite's.
 */
function homeStoreLine(file, before, deckPid) {
  const now = homeStats(file);
  const changed = Object.keys(now).filter((name) => JSON.stringify(now[name]) !== JSON.stringify(before[name]));
  if (changed.length === 0) return undefined;
  const line = `home store changed: ${changed.join(', ')}`;
  const deck = deckPid();
  if (deck === null) return { red: true, line };
  return { red: false, line: `${line}; live deck ${deck ?? 'unknown'} up` };
}

/**
 * The Rune deck's `cargo fmt --check` then `cargo test` (rune-deck-ui S19; A3; ui-design-workflow S7) when
 * `which('cargo')` finds it on Windows, else the one line the gate prints instead: off Windows the deck's tests
 * run in CI's Windows job, not in every gate, and a gate a test starts (its env carries the outer gate's guard)
 * leaves them to the outer one. `--check` only reports: the gate never rewrites a source file.
 * The command is the path `which` found: a bare `cargo` is looked up in the checkout first on Windows.
 * Its `env` is what the spawn adds: `CARGO_TARGET_DIR`, the shared Rune build (cheap-suite S3; L5).
 * A `selection` with files (a `--since` gate, never a full run) whose `changed` names nothing under `deck/`
 * and no `FULL_TRIGGERS` file skips it (spec 8). At slice scope, `env.PILOT_TEST_SCOPE` `slice`, it is deferred to
 * integrate's wide gate (tested-once spec 3).
 */
export function cargoStep(env, which = (cmd) => onSearchPath(`${cmd}.exe`, env, platform), platform = hostPlatform(), selection) {
  if (platform !== 'win32') return { skip: 'rune deck: cargo test runs on Windows only, skipped' };
  if (env.PILOT_GATE_HOME_STORE) return { skip: 'rune deck: a gate inside the gate, skipped' };
  if (selection?.files && !selection.changed.some((rel) => rel.startsWith('deck/') || FULL_TRIGGERS.includes(rel))) {
    return { skip: `rune deck: nothing under deck/ changed since ${selection.since.slice(0, 7)}, skipped` };
  }
  if (env.PILOT_TEST_SCOPE === 'slice') return { skip: CARGO_DEFERRED };
  const cargo = which('cargo');
  if (cargo === null) return { skip: CARGO_MISSING };
  const manifest = ['--manifest-path', 'deck/rune/Cargo.toml'];
  return {
    steps: [{ command: cargo, args: ['fmt', '--check', ...manifest] }, { command: cargo, args: ['test', '--no-fail-fast', ...manifest] }],
    env: { CARGO_TARGET_DIR: runeTargetDir(env, platform) },
  };
}

/**
 * Runs `rune`'s steps in order, or prints its skip line; the first non-zero exit status, 1 when a step could
 * not start or was killed, and no step after it starts. All of it runs under `hold` on the shared build
 * (no-main-cut S8), red and named when the hold cannot be had. Before the steps `bound` keeps the shared target bounded
 * (A3), one line when it wiped it; a wipe that fails is named and the steps run on what is left. Then `stale`
 * dates `deck/rune`'s own sources, so the build is this worktree's and never another's from the shared target;
 * one that fails is named and red.
 */
function runeDeck(rune, { spawn, cwd, env, bound, stale, hold }) {
  if (rune.skip) {
    process.stdout.write(`${rune.skip}\n`);
    return 0;
  }
  const dir = rune.env.CARGO_TARGET_DIR;
  // no-main-cut S8: one gate at a time in the shared build, from the bound to the last cargo step; one that
  // cannot hold it is red and builds nothing, since building beside a live holder is the LNK1104 race.
  let held;
  try {
    held = hold(dir, { cwd });
  } catch (err) {
    process.stderr.write(`gate: rune deck: could not hold ${dir}: ${firstLine(err)}\n`);
    return 1;
  }
  try {
    return heldDeck(rune, { spawn, cwd, env, bound, stale }, dir);
  } finally {
    // A release Windows refuses (EPERM, EBUSY) keeps the steps' status; the dead-holder takeover frees it later.
    try {
      held.release();
    } catch (err) {
      process.stderr.write(`gate: rune deck: could not release ${dir}: ${firstLine(err)}\n`);
    }
  }
}

/** `runeDeck`'s steps under the hold on the shared build `dir`. */
function heldDeck(rune, { spawn, cwd, env, bound, stale }, dir) {
  try {
    const { wiped, units } = bound(dir);
    if (wiped) process.stdout.write(`rune deck: shared build held ${units} units, over ${RUNE_TARGET_MAX}, wiped ${dir}\n`);
  } catch (err) {
    process.stderr.write(`gate: rune deck: could not bound ${dir}: ${firstLine(err)}\n`);
  }
  const crate = path.join(cwd, 'deck', 'rune');
  try {
    stale(crate);
  } catch (err) {
    process.stderr.write(`gate: rune deck: could not date ${crate}: ${firstLine(err)}\n`);
    return 1;
  }
  for (const step of rune.steps) {
    // A clean `fmt --check` prints nothing, so each step names itself and the log shows it ran.
    process.stdout.write(`rune deck: cargo ${step.args.join(' ')}\n`);
    const run = spawn(step.command, step.args, { cwd, env: { ...env, ...rune.env }, stdio: 'inherit', windowsHide: true });
    if (run.error) process.stderr.write(`gate: rune deck: ${step.command} ${step.args[0]} did not start: ${run.error.message}\n`);
    const status = run.status ?? 1;
    if (status !== 0) return status;
  }
  return 0;
}

/**
 * One `home store written: <file> by <pid> <argv>` line per write the deck store refused under the
 * gate (home-store-guard spec 1; L4), from the log `refuseGateHomeWrite` appends `<pid>\t<argv>\t<file>` to.
 */
function writerLines(log) {
  return fs
    .readFileSync(log, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const pid = line.slice(0, line.indexOf('\t'));
      const argv = line.slice(line.indexOf('\t') + 1, line.lastIndexOf('\t'));
      return `home store written: ${line.slice(line.lastIndexOf('\t') + 1)} by ${pid} ${argv}`;
    });
}

/**
 * Checks every file's syntax first (audit-f6 L1), red without the ledgers or the suite on a fault.
 * Rebuilds the ledgers next, red without the suite when one was stale or could not build; then
 * runs the suite, a big run in a gate slot, between two censuses and returns its exit status: 1 when it was
 * killed, could not start, or left a process running; one over `ceiling` or `gitCeiling` only warns; a
 * process table that cannot be read is red. The count goes to `spawns`, or a temporary file.
 * With `--since=<ref>` (suite-at-landing S1; L7) it prints the scope line first and runs only the
 * selection, the flag kept from `node`; an empty selection runs no node, only the cargo step, a null one runs full.
 * With `homeStore` it is red too when that file's stat changed and `deckPid()` names no deck.
 * With `homeStore` and `which` it runs `cargoStep`'s steps after the suite, in that window, red when one fails,
 * given the selection, holding the shared target with `hold` and bounding it with `bound` first.
 * With `--cost` (cheap-suite S1; L4) it adds the cost reporter and prints the cost table last, its status unchanged.
 */
export function runGate(args, { syntax = () => undefined, ledgers = () => [], cwd = ROOT, spawn = spawnSync, slot = takeSlot, read = processTable, spawns, ceiling = SPAWN_CEILING, gitCeiling = GIT_CEILING, select = selectTests, homeStore, deckPid = deckPidNow, which, platform = hostPlatform(), bound = boundTarget, stale = staleRoot, hold = holdBuild, ...rest } = {}) {
  if (!syntaxClean(syntax, cwd)) return 1;
  const cost = args.includes('--cost');
  args = args.filter((arg) => arg !== '--cost');
  const sinceArg = args.findLast((arg) => /^--since(=|$)/.test(arg));
  let selection;
  if (sinceArg === '--since') {
    process.stderr.write('gate: --since takes its ref as --since=<ref>\n');
    return 1;
  }
  // tested-once A2: `pilot test --scope slice` sets `slice`, `pilot integrate` `merge` (merge-rules L5); anything else is wide.
  const scope = ['slice', 'merge'].includes(process.env.PILOT_TEST_SCOPE) ? process.env.PILOT_TEST_SCOPE : 'wide';
  // The wide call is unchanged: `selectTests`'s default scope is wide.
  if (sinceArg !== undefined) selection = select({ cwd, since: sinceArg.slice('--since='.length), ...(scope === 'wide' ? {} : { scope }) });
  // fundamentalist-evidence L3: named test files are a selected run too, so `npm test -- <file>` takes no slot and defers cargo.
  // A script name, not a flag's value (`--test-reporter spec`).
  const named = sinceArg === undefined && args.some((arg) => !arg.startsWith('-') && /\.[cm]?[jt]s$/.test(arg));
  const cargo = named && homeStore !== undefined && which ? { skip: CARGO_DEFERRED }
    : homeStore !== undefined && which ? cargoStep({ ...process.env, PILOT_TEST_SCOPE: scope }, which, platform, selection) : undefined;
  // The standing cargo deferral is not named in the scope line, so `pilot test` reuses a slice-scope run that left
  // nothing else out (tested-once spec 3a, A6); its own `CARGO_DEFERRED` line marks the row, and cargo runs at CI and land.
  if (sinceArg !== undefined) {
    process.stdout.write(`${scopeLine(selection)}\n`);
    args = args.filter((arg) => !/^--since(=|$)/.test(arg));
  }
  if (!ledgersCurrent(ledgers, cwd)) return 1;
  // An empty selection starts no node; its cargo step still runs, or prints why not, which marks a deferral.
  const nodeless = selection?.files?.length === 0;
  if (nodeless && !cargo?.steps) {
    if (cargo?.skip) process.stdout.write(`${cargo.skip}\n`);
    return 0;
  }
  // `node --test` reads a file argument as a glob, so a metacharacter in the checkout's path is escaped.
  if (selection?.files) args = [...args, ...(selection.argv ?? selection.files).map(escapeGlob)];
  // A full run or a selection past TURN_FILES takes a slot (test-turns spec 1): a smaller one is cheap and starts at once,
  // and names `selected` for its suite (R9), so a gate its tests start takes no slot either.
  const held = selection?.files?.length <= TURN_FILES || named ? { slot: process.env.PILOT_GATE_SLOT || 'selected', release() {} } : slot({ cwd, env: process.env });
  let scratch;
  try {
    if (spawns === undefined || homeStore !== undefined || cost) scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-gate-spawns-'));
    const file = spawns ?? path.join(scratch, 'spawns.txt');
    fs.writeFileSync(file, '');
    const costFile = cost ? path.join(scratch, 'cost.jsonl') : undefined;
    if (costFile) args = costArgs(args, costFile);
    const guard = homeStore === undefined ? undefined : { store: homeStore, log: path.join(scratch, 'home-writes.txt') };
    if (guard) fs.writeFileSync(guard.log, '');
    let before;
    try {
      before = pilotProcesses(read(), {});
    } catch (err) {
      before = err;
    }
    const storeBefore = homeStore === undefined ? undefined : homeStats(homeStore);
    const run = nodeless ? { status: 0 } : spawn(process.execPath, gateArgv(args, os.availableParallelism(), cwd, { short: selection?.argv !== undefined }), {
      cwd,
      env: gateEnv(process.env, held.slot, file, guard),
      stdio: 'inherit',
      windowsHide: true,
    });
    if (run.error) process.stderr.write(`gate: node --test did not start: ${run.error.message}\n`);
    // rune-deck-ui S19: inside the home-store window and under its guard env, so a Rust test's scratch daemon
    // that writes the home store is caught, and before the census, so one left running is too.
    const rune = guard && cargo ? runeDeck(cargo, { spawn, cwd, env: gateEnv(process.env, held.slot, file, guard), bound, stale, hold }) : 0;
    let after;
    try {
      if (before instanceof Error) throw before;
      after = census(before, { cwd, read, deckPid, ...rest });
    } catch (err) {
      after = { red: true, lines: [`left running: cannot tell, the process table did not read (${firstLine(err)})`] };
    }
    const count = spawnCount(file);
    const home = homeStore === undefined ? undefined : homeStoreLine(homeStore, storeBefore, deckPid);
    const written = guard ? writerLines(guard.log) : [];
    process.stdout.write(`${[...after.lines, ...spawnLines(count, ceiling, gitCeiling), ...(home ? [home.line] : []), ...written].join('\n')}\n`);
    if (costFile) process.stdout.write(costLines(costFile, count.owners));
    return after.red || home?.red || written.length > 0 || rune !== 0 ? 1 : (run.status ?? 1);
  } finally {
    held.release();
    if (scratch) fs.rmSync(scratch, { recursive: true, force: true });
  }
}

/**
 * Whether this module is the entry point: `{ run: true }`; `{ run: false }` when another file imported it;
 * `{ run: false, error }` when argv[1] is missing or does not resolve, so the gate never passes by not running.
 * Real paths on both sides: a junction or a short path must not skip the run and pass silently.
 */
export function mainGuard(argv1, selfUrl) {
  try {
    if (!argv1) throw new Error('no script path');
    return { run: fs.realpathSync(argv1) === fs.realpathSync(fileURLToPath(selfUrl)) };
  } catch {
    return { run: false, error: `gate: argv[1] (${argv1}) did not resolve, so the gate cannot tell it was run` };
  }
}

/**
 * The first `dependencies` name in `root`'s package.json with no `node_modules/<name>/package.json`
 * under `root`, or undefined when every one is installed (gate-script A1). `optionalDependencies` are
 * skipped, and a `node_modules` above `root` does not count.
 */
export function missingInstall(root) {
  const { dependencies = {} } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  return Object.keys(dependencies).find((name) => !fs.existsSync(path.join(root, 'node_modules', name, 'package.json')));
}

const guard = mainGuard(process.argv[1], import.meta.url);
if (guard.error) {
  process.stderr.write(`${guard.error}\n`);
  process.exitCode = 1;
} else if (guard.run && missingInstall(ROOT)) {
  process.stderr.write('node_modules missing: run npm ci\n');
  process.exitCode = 1;
} else if (guard.run) {
  // home-store-guard L1: only this entry arms the home store check, so the gate's own tests never stat the real store.
  const homeStore = path.join(os.homedir(), '.claude', 'pilot', 'deck.json');
  // rune-deck-ui S19: only this entry arms the Rune deck's cargo step too, under the home-store guard.
  const which = (cmd) => onSearchPath(`${cmd}.exe`);
  process.exitCode = runGate(process.argv.slice(2), { syntax: syntaxErrors, ledgers: rebuildLedgers, homeStore, which });
}
