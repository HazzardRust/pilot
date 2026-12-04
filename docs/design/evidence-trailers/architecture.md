# evidence-trailers: a slice's trailers survive a clear

Ticket `itm_0459cd35c36e` · base `hazzardrust-pilot` (3f939557) · ledger row C9 · proposal itm_a2f84d1cca4f · ADR NNNN

## Overview

- **What changes**: When a slice reports, its `Evidence:`, `Reviewed-by:` and `Fixes:` lines go into the run record, and `pilot integrate` reads them from there.
- **Why**: Today they live only in the reporting agent's message. A clear or hand-off before integration loses them, and the evidence is re-run.
- **What you'll notice**: After a clear, the pilot integrates a reported slice with one plain `pilot integrate` call.
- **Can it be undone**: Yes. It adds one optional record field and one reader. Old run.json files read as today.

## 1. Problem

A slice's merge commit must carry a `Reviewed-by:` per reviewer and an `Evidence: B<k> <kind>: <seen>` per
behaviour, or `pilot integrate` refuses it (`scripts/integrate.mjs:107-133`). Those lines exist only in the
implementer's report, a message in the pilot's (or co-pilot's) context. When that context is cleared, handed off
or reset between the report and the integrate call, they are gone: "S1's Evidence trailers lived only in the
pre-clear pilot's context", "a context reset lost the S3 and S2 implementer reports, so their evidence trailers
were re-run". The pilot also retypes each line into a Bash command, single-quoted by hand (`agents/pilot.md:426`).

## 2. Spec

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | When an implementer reports, the pilot or co-pilot sends the slice's trailer lines in the same `deck_status` call that moves its row to `pushed <sha7>`, as `trailers: {"S<n>": {at, lines}}`; the deck stores them and mirrors them to `docs/design/<slug>/run.json`. | A deck test: lines sent, deck restarted from its store, `GET /api/record` and run.json hold them byte-identical: 0 lines lost or altered. |
| 2 | `pilot integrate <slice>` with no `--trailer` takes the slice's lines from run.json (row by `branch` -> `S<n>` -> `trailers[S<n>]`); any `--trailer` given wins whole. *practitioner: release engineer, provenance byte-identical* | An integrate test with lines only in run.json: the merge's `git log -1 --format=%(trailers)` equals them, 1 for 1; with `--trailer` given, only those. |
| 3 | *implied, assumed (A2)*: recorded lines are bound to the slice tip they were reported at; integrate refuses a branch whose tip is not `at`, naming both SHAs and the re-send, nothing merged. | An integrate test: tip moved past `at` -> 1 refusal, 0 commits added to the feat tip. |
| 4 | *implied*: the deck refuses a line that is not one `Key: value` line, has a key other than `Evidence`, `Reviewed-by`, `Fixes`, holds a control character, or passes 400 characters; more than 24 lines a slice; a key not `S<n>`; an `at` not 7-40 hex. One rule, shared with integrate. | Deck tests: one refusal per case (at least 7), each naming its field. |
| 5 | *implied*: the session-start hook leaves `trailers` out of the record it hands a fresh session, so 20 slices of evidence never clip `next` or `finished` past its 16,000 characters. | A hook test: a record with `trailers` hands over none, `next` intact. |
| 6 | After bar: friction rows naming a trailer lost at a clear, reset or hand-off fall from ~5 of 51 to 0 on runs started after landing. *practitioner: the analyst's C9 count* | The C9 recount over deck.json friction `/trailer/`, command quoted, on the next 5 runs. |

## 3. Findings

- `scripts/integrate.mjs:62` `TRAILER` (one `Key: value` line, exported; `scripts/handoff.mjs:36` imports it);
  `:426-468` argv `trailers` checked by `TRAILER` before any read, then `assertSecurityVerdict`/`assertEvidence`
  (`:107-133`) against the slice file; `:136` `recordIn(cwd, head)` reads `docs/design/<slug>/run.json` in `--dir`;
  `:80-86` the row is found by `branch === slice`; `:309`, `:539` trailers reach git as argv by `spawnSync`, no shell.
- `deck/runs.mjs:246` `RECORD_ORDER`; `:501` `recordFields` validates each record field; `:571` `nextRecord`
  overwrites a sent field whole (friction alone appends). `deck/server-tools.mjs:487-502` passes each field by name;
  `:203` `mirrorRecord` writes run.json less `qaComment`, `principles.report`.
- `hooks/session-handoff.js:510-518` `saved()` strips `qaComment` and `principles.report` before the 16,000-char clip
  (`:120`, `:202`, `:268`, `:380`); `slices` sits early in `RECORD_ORDER`, so a large field there would clip `next`.
- `deck/scratch.mjs:56` re-checks a seeded run.json through `recordFields`, so a new field must be optional.
- Who writes: only the pilot and a co-pilot hold `deck_status`; the implementer has no deck tool
  (`agents/pilot-implementer.md:229-249` reports `B<k> <kind>: <seen>` rows and `Verdict:` lines to its addressee).
  Both already send `pushed <sha7>` when a report lands (`agents/pilot-co-pilot.md:42-43`, `agents/pilot.md:597`).
- `scripts/test/measure-prompt.test.mjs` pins `agents/pilot.md`'s size; step 5's text shrinks here.

**Seams**

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Trailer rule (`scripts/trailers.mjs`, new) | `TRAILER`, `RECORDED_KEYS`, `trailerRefusal(line, keys?)` | `integrate.mjs:62`'s regex and the key allow-list both callers need; deletion test: the rule reappears in deck and integrate | in-process |
| Run record (`deck/runs.mjs`) | `recordFields({slug, trailers})`, `nextRecord(prev, given)` | the `trailers` shape check, the per-slice merge | in-process |
| Integrate (`scripts/integrate.mjs`) | `integrate(branch, {cwd, trailers})` | where the lines come from (argv, else record) and the `at` check | local-substitutable (git in a temp repo) |
| Saved record (`hooks/session-handoff.js`) | `recordFor(cwd)` -> `{record}` | one more key left out | in-process |

## 4. Ubiquitous language

- **trailer line**: one `Key: value` line a slice merge carries: `Evidence:`, `Reviewed-by:` or `Fixes:`.
- **recorded lines**: a slice's trailer lines in the run record, `trailers[S<n>].lines`.
- **at**: the slice tip SHA the recorded lines were reported for.
- **re-send**: a `deck_status` call replacing `trailers[S<n>]` whole, made by whoever moved the tip.

## 5. Locked decisions

- **L1** Grilling depth `forks` (user, itm_ce42f898d973): only questions whose paths fork the deliverable are posted.
- **L2** One record field, `trailers`, beside `friction` in `RECORD_ORDER`, not a cell on each slice row: rows are the deck's table, read at a glance (`deck/status.mjs:105-115`, 400-char cells), and the hook's clip falls after `slices`. Rejected: `ROW_FIELDS += trailers`.
- **L3** The lines reach git from the record as argv, never through a shell; the deck refuses control characters and any key outside the allow-list so no recorded line forges another trailer (`Co-Authored-By`, `Signed-off-by`). Rejected: free keys, matching argv's looser rule.
- **L4** The allow-list and `TRAILER` live once, in `scripts/trailers.mjs`, imported by the deck and integrate (main, on spec 4). Rejected: a copy in `deck/runs.mjs`.
- **L5** Per-slice replace on write: a call's `trailers.S2` replaces S2's entry whole and leaves S1's; `lines: []` removes it. Rejected: append, which would keep a fix round's stale lines.

## 6. Assumed decisions

- **A1** *assumed*: the writer is the pilot or co-pilot, in the `pushed <sha7>` call the report already triggers (question itm_1bdd367e51f8). Tradeoff: a one-turn window between report and that call remains; no crew permission widens. Rejected: the implementer adds its lines as git trailers on a last commit after review and integrate parses the branch; zero window and no relay, but that commit moves the reviewed tip and spec 1's record evidence becomes the branch's.
  Answer (user, itm_1bdd367e51f8): "Pilot via deck_status", the default.
  Verdict: stands — the user chose Pilot via deck_status on itm_1bdd367e51f8
- **A2** *assumed*: `at` binds the lines to a tip. Whoever moves the tip re-sends: the implementer rebases before it reports (`agents/pilot.md:409`) and a fix round reports anew, so the `pushed` call carries the new `at`; a pilot-side rebase re-sends the same lines with the new `at` in the call that records the new tip. Tradeoff: a legitimate rebase costs one call. Rejected: no binding, which lands a fix round's stale evidence.
  Verdict: stands — today's two landings showed a tip moved by a later commit goes unnoticed; binding to the reported sha names it, and the re-send rule keeps a rebase from being a dead end
- **A3** *assumed*: any `--trailer` on argv wins whole over the record. Tradeoff: a pilot passing only `Fixes:` must pass all; `assertEvidence` refuses loudly if not. Rejected: merging argv and record, two sources for one commit.
  Verdict: stands — a brief that carries trailers is the newer word, and mixing two sources would hide which evidence landed
- **A4** *assumed*: recorded lines stay after integration and ride run.json into the feature's history. Tradeoff: run.json grows by ~1 KB a slice. Rejected: clearing them at `integrated`, a hidden write.
  Verdict: stands — the closing report and a resumed session read the record after integration, and no queued ticket trims it

## 7. Out of scope

- `pilot handoff --trailer` (record-commit trailers, `agents/pilot.md:620`); the implementer's report format.
- Giving the implementer a deck tool; the brief.md fixed-model trailer mismatches (~30 C9 rows, not a stop).

## 8. Slices

Width 1; longest stem 2

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | The run record keeps a slice's trailer lines (walking skeleton) | 1, 4, 5 | `scripts/trailers.mjs` (new), `deck/runs.mjs`, `deck/server-tools.mjs`, `deck/tools.mjs`, `hooks/session-handoff.js`, `deck/test/record-trailers.test.mjs` (new), `hooks/test/session-handoff.test.js`, `docs/adr/NNNN-evidence-trailers.md` (new) | – | typescript, security | [S1](slices/S1.md) |
| S2 | Integrate takes the recorded lines and the crew sends them | 2, 3, 6 | `scripts/integrate.mjs`, `scripts/test/integrate-record-trailers.test.mjs` (new), `agents/pilot.md`, `agents/pilot-co-pilot.md`, `scripts/test/measure-prompt.test.mjs` | S1 (`scripts/trailers.mjs`, the `trailers` record field) | typescript, security | [S2](slices/S2.md) |

red team: S1's first behaviour walked against `deck/server-tools.mjs:487-502`: it lists record fields by name, so a
`trailers` sent and not listed is silently dropped; S1 owns that file and B1 reads it back through the tool, not
`recordFields` alone. `deck/scratch.mjs:56` re-checks a seed through `recordFields`: `trailers` optional (old seeds
read). S2's B1 walked against `integrate.mjs:445`: argv is checked before the record is read, so recorded lines
must pass the same `trailerRefusal` after `recordIn`, or a hand-edited run.json bypasses the key allow-list; S2's
B3 pins that. The seam S1 and S2 could each half-build is the allow-list: L4 puts it in S1's `scripts/trailers.mjs`
only. S2 changes `agents/pilot.md`, under a size pin: S2 owns the pin.

## 9. Acceptance evidence

1. On a scratch deck, a `deck_status` with `trailers.S1` then a deck restart: `GET /api/record` and run.json show the lines verbatim.
2. A line `Co-Authored-By: x` or one with `\x1b` sent: refused, naming `trailers.S1.lines[0]`.
3. A fresh session's hand-off notice: no `trailers` key, `next` present.
4. `pilot integrate --dir <feat> slice/<slug>-s1` with no `--trailer`: the merge's trailers equal the record's.
5. The slice re-pushed past `at`: integrate refuses, naming both SHAs.
6. On the next 5 runs: the C9 recount prints 0 lost-at-clear rows.

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1, 4, 5 |
| S2 | planned | – | – | – | S1 | 2, 3, 6 |
| Evidence trailers in the run record | planned | `feat/evidence-trailers` | – | – | S2 | 1-6 |
