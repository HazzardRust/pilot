# Spawns re-measured (S4: spec 1a, 1b, 1c)

Seven full suites on one machine (Windows 11, this checkout's worktrees), 2026-12-07, run one after another, each
`node scripts/gate.mjs --cost` in a clean worktree at the sha named, joined with
`node docs/design/pins-remeasured/spawn-diff.mjs`. No CI reading is used as either side (L1).

## The runs

| run | sha | started | tests | spawn line | gate |
| --- | --- | --- | --- | --- | --- |
| before | `a1ab4e76` | 11:23 | 6005, pass 5973, fail 0 | `spawns 13212 (node 1019, git 11770, other 423)` | red on its own pin 13136 |
| after | `fc146bd8` | 11:34 | 6005, pass 5973, fail 0 | `spawns 13215 (node 1019, git 11773, other 423)` | red on its own pin 13137 |
| tip 1 | `01cd9dfa` | 11:51 | 6082, pass 6050, fail 0 | `spawns 13222 (node 1021, git 11778, other 423)` | green |
| tip 2 | `01cd9dfa` | 12:13 | 6082, pass 6049, fail 0, cancelled 1 | `spawns 13222 (node 1021, git 11778, other 423)` | red: cancelled test |
| tip 3 | `01cd9dfa` | 12:32 | 6082, pass 6049, fail 0, cancelled 1 | `spawns 13217 (node 1021, git 11775, other 421)` | red: cancelled test |
| tip 4 | `01cd9dfa` | 12:55 | 6082, pass 6050, fail 0 | `spawns 13219 (node 1021, git 11775, other 423)` | green |
| tip 5 | `01cd9dfa` | 13:05 | 6082, pass 6050, fail 0 | `spawns 13219 (node 1021, git 11775, other 423)` | green |

`01cd9dfa` is `feat/pins-remeasured` with S1, S2 and S3 integrated (L6). The cancelled test in tips 2 and 3 is
`scripts/test/evidence-mutation.test.mjs` "the cap holds", past its 60 s timeout while other repositories' gates
shared the machine; that file read 345 spawns in every run, so the cancellation moved no count. Three of the five tip
runs are green; all five count towards the max and range.

## 1a: the +36 of 2026-12-05

`a1ab4e76..fc146bd8` is two commits, `45676186` and `fc146bd8`, which change only `scripts/gate.mjs`'s pin comment and
`docs/design/evidence-trailers/run.json`; `hazzardrust-pilot` `aeb845f9` is already an ancestor of `a1ab4e76`. The two
shas run the same tests. Measured on one machine:

```
$ node docs/design/pins-remeasured/spawn-diff.mjs diff before-a1ab4e76.txt after-fc146bd8.txt
deck/test/doctor-defender.test.mjs 99 102 +3
residual 0 (git 0)
```

| file | before | after | delta | cause |
| --- | --- | --- | --- | --- |
| `deck/test/doctor-defender.test.mjs` | 99 | 102 | +3 | drift: the same file moves 102 to 105 on one sha (1b) |

Residual 0 (git 0), within the 1b range of 5 (git 3). So the +36 / +11 of 2026-12-05 holds no test growth: it was
CI windows-latest's `13137` on `a1ab4e76` set against this machine's `13173` on `fc146bd8`, the same code, a
machine delta plus drift. The measurement L1 forbids.

The same code reads 13212 today against 13173 on 2026-12-05, +39 on one machine across two days. No cost table of
the 2026-12-05 run was kept, so that growth cannot be split by file here; the drifting files below read the
machine's live state, which is where it would be expected to come from.

Since `fc146bd8` the feature's base has grown by four spawns, both from tests merged between them:

```
$ node docs/design/pins-remeasured/spawn-diff.mjs diff after-fc146bd8.txt tip-run5.txt
deck/test/idle-grant.test.mjs 0 2 +2
hooks/test/context-size.test.js 5 7 +2
residual 0 (git 0)
```

## 1b: drift on one sha

```
$ node docs/design/pins-remeasured/spawn-diff.mjs drift tip-run1.txt tip-run2.txt tip-run3.txt tip-run4.txt tip-run5.txt
deck/test/doctor-defender.test.mjs 102 105 (git 99 102)
scripts/test/gate-census.test.mjs 5 7
total min 13217 max 13222 range 5 (git min 11775 max 11778 range 3)
```

The kind column is read from the saved cost tables' git, node and other columns; `drift` prints only spawns and git.

| file | min | max | kind | source |
| --- | --- | --- | --- | --- |
| `deck/test/doctor-defender.test.mjs` | 102 | 105 | git | runs the whole `pilot doctor` (`main` with no args) against the real checkout; its worktrees row (`deck/doctor.mjs` `worktreesRow`, `notInPilot`) spends git per linked worktree state, which other sessions change between runs |
| `scripts/test/gate-census.test.mjs` | 5 | 7 | other | "the leak fixture is red and names it" runs a gate whose `census` (`scripts/gate.mjs`) reads the process table every poll until a 2 s grace ends, so the reads it spends follow wall-clock time |

## 1c: the ceilings (A4)

| | five-run max | range | Windows-CI delta | ceiling |
| --- | --- | --- | --- | --- |
| spawns | 13222 | 5 | 9 | **13236** |
| git | 11778 | 3 | 6 | **11787** |

All five tip runs sit under both (13217-13222 / 11775-11778), as do the two old-sha runs (13212, 13215 / 11770, 11773).
The margin covers drift within a session; it does not cover the +39 a machine gained across two days, which a
landing on a changed machine may meet first.
