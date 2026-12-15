# land-again-kept: Land again keeps the resolution

## Overview

- **What changes**: After a landing conflict, `Land again` keeps the committed resolution. It does so even when the run record (`docs/design/<slug>/run.json`) was committed since. A tip whose only later commits touch that file lands on its parent's green checks.
- **Why**: On blocking-bar one landing took 4 attempts. Two hand-made resolutions were thrown away and merged again. The deck's own record commits caused it. Three Gate runs were started by hand, since GitHub runs no PR checks while a PR conflicts.
- **What you'll notice**: One `Land again` after a conflict lands; no "checks none" refusal on a record-only tip; no hand-started Gate runs.
- **Can it be undone**: Two-way door. A revert brings back the re-merge and the refusal. Nothing stored changes shape.

## 1. Problem

When a gate2 landing conflicts, the lander resolves the merge in the kept land worktree and says `Land again`. Between the two presses the deck writes the run record (its "refused" row, a pilot's `deck_status`), and the next `pilot land` commits it (`scripts/land.mjs:272`) and pushes it. The kept resolution's second parent is then not the feature tip, so `resume` (`scripts/sync.mjs:257`) discards it and re-merges from scratch, throwing away the lander's work. The pushed record commit has no CI run, so the attempt after that is refused "checks none" until someone dispatches a Gate run by hand.

## 2. Spec

Agreed by the user (itm_1845a054b0ef, Agree): lines 1-5 as below.

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | `Land again` after a run-record commit on feat lands the lander's kept resolution: pilot's tree is the resolution's tree but for `docs/design/<slug>/run.json`, taken from the feat tip, and the feat tip is an ancestor of pilot (the PR reads merged). | `scripts/test/land-conflict.test.mjs`: conflict, resolve, a run.json commit on feat plus run.json left dirty, land → code 0, `shared.txt` "resolved", `merge-base --is-ancestor feat/b pilot`. *practitioner: release engineer, modelled on the blocking-bar graph 06a866f6 → 490e48d5* | 0 re-merges; 1 landing |
| 2 | A feat tip with no checks, whose commits past the nearest checked first-parent ancestor C touch only this run's run.json, lands on C's green: no "checks none" refusal; the check line names C and the tip. | `scripts/test/checks.test.mjs` over a fake host: tip none, parent green → ok, line `checks green at <c7> (run record to <t7>)`; a land fixture test with the same graph lands. | 0 refusals; 1 line naming both shas |
| 3 | *(implied, security)* Still refused: any other path past C; run.json as a symlink, executable or submodule; a rename from another path into run.json; another slug's run.json; a red or pending tip; C red, pending or none. | One table test over a scratch repo in `scripts/test/land-checks-record.test.mjs` (new). *practitioner: security reviewer, a relaxed gate is proved by its refusal rows* | 11 rows refused |
| 4 | *(implied)* A kept resolution whose source moved by anything but run.json is discarded and re-merged as today. | `land-conflict.test.mjs`: a code commit on feat after the resolution → the kept resolution is not what lands. | 1 test |
| 5 | ADR 0201's consequence "a run.json-only commit takes its parent's checks (L5)" holds after the record commit is pushed; the run ADR amends 0201 L5. *practitioner: the ADR reader* | The ADR diff. | 1 ADR |

## 3. Findings

- `scripts/land.mjs:257-259` reads `checksGate` on HEAD after `catchUp`, before `commitRecords` (ADR 0201 L5): right on the first attempt, wrong once that attempt pushed its record commit and a later one reads it as HEAD.
- `scripts/land.mjs:272-274` `commitRecords(cwd)` then `pushFeature`: the record commit becomes `source` and is pushed before `resume` runs (`:283`).
- `scripts/sync.mjs:252-279` `resume`: `ofSource` accepts a resolution only when its second parent is `source` or such a resolution; otherwise `removeWorktree` and `false` (re-merge). Shared with `sync` (main into pilot) and the prepared trial (`mergeIntoPilot` `push: false`).
- Git, checked: 06a866f6 p2 = c2f60768 (a resolution of ca948c1c); 490e48d5 (run.json only) then discarded it; 643d4d86 p2 = 490e48d5; 56fad11d (run.json only) discarded it; 52d3307a p2 = 56fad11d landed as dc4871c4.
- GitHub, checked: feature PR #203 (draft, base hazzardrust-pilot) got no `pull_request` Gate run for the pushes of ca948c1c, 490e48d5, 56fad11d; only `workflow_dispatch` runs 47233360333, 47236878851, 47238699033. GitHub starts no `pull_request` workflow while a PR has a merge conflict, so a record commit pushed during a conflict is CI-less by construction.
- `scripts/checks.mjs:60` `checksGate`, `:86` `provenTree`; `scripts/test-cli.mjs:48` also calls `provenTree` (unchanged).
- Precedent: `scripts/test-ledger.mjs:16` `RECORDS` and ADR 0229 L4 already treat `docs/design/*/run.json` as outside the tested tree.
- `scripts/merge-generated.mjs` `autoResolves('docs/design/x/run.json')` is true: run.json is a generated file in merges.
- Tests: `scripts/test/land-conflict.test.mjs` (`resolved` fixture, `:79-90`), `scripts/test/sync-resume.test.mjs`, `scripts/test/checks.test.mjs`.
- Overlap: none. handoff-trace owns `deck/run-look.mjs`, `deck/server-*.mjs`, `deck/trace.mjs`, `scripts/handoff.mjs` …; stoppers-reasons `deck/stopper*.mjs`; itm_c15c1d0a5c23 `deck/store-runs.mjs`; itm_1ecf818dfd91 `deck/lane-ticket.mjs`. None touches `land.mjs`, `sync.mjs`, `checks.mjs`.

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Checks (`scripts/checks.mjs`) | `runRecordOnly(git, from, to, slug)`, `checkedTip({ host, git, sha, slug })` beside `checksGate`, `provenTree` | the record-only predicate and the first-parent walk to C | remote-but-owned (host faked in tests) |
| Resume (`scripts/sync.mjs`) | `resume({ …, stale? })` | re-parenting a resolution onto a source that moved by the record only | local-substitutable (scratch repos) |
| Land (`scripts/land.mjs`) | `land(...)`, `main(...)` unchanged | the two calls above, wired with the run's slug | local-substitutable |

Deletion test: `runRecordOnly` deleted puts the trust rule in two callers that must agree: earns its keep. `checkedTip` deleted leaves land walking ancestors itself: earns its keep. `stale` is a predicate, not a module; no fold slice.

## 4. Ubiquitous language

- **Run record**: `docs/design/<slug>/run.json` of this run, a 100644 blob; nothing else.
- **Record-only**: `from` is an ancestor of `to` and `git diff --no-renames --name-only from to` names exactly the run record, a 100644 blob at `to`.
- **Checked commit (C)**: the nearest first-parent ancestor of the tip with any checks, past which the tip is record-only.
- **Kept resolution**: the lander's committed merge in the land worktree.
- **Re-parent**: a new commit with the kept resolution's tree, message and author, the run record's blob from `source`, parents `(resolution^1, source)`.

## 5. Locked decisions

- **L1** Grilling depth FORKS (the user, itm_8720b33520d3).
- **L2** Record-only is a tree diff, never authorship: the git author is free text, and a push to feat can already push code. Exact path `docs/design/<slug>/run.json`, slug from `feat/<slug>`, mode 100644 at `to`, `--no-renames` so a rename out of code shows its deletion. Rejected: the `RECORDS` glob (another slug's record or `principles.md` would ride); author or committer checks.
- **L3** C stands in only when the tip reads `none`; red, pending or unread at the tip refuse as today, and C must pass `checksGate`. Rejected: always reading C (a red tip would be ignored). ADR 0201 L11 (no override) holds: nothing here passes a red run.
- **L4** The kept resolution is re-parented onto `source`, not landed with its old second parent: the feat tip must be an ancestor of pilot, or the PR never reads merged and `comment` polls to timeout. Rejected: landing the stale second parent; `git rerere` replay (loses the lander's non-conflict edits and still re-merges).
- **L5** `resume` stays generic: `stale` is optional, `sync` passes none, so main-into-pilot is unchanged.
- **L6** The run record in the re-parented tree is `source`'s (the generated side, as `autoResolves` takes it).
- **L7** `provenTree` reads C too, so the cheap-suite selection runs since C's proved tree.
- **L8** Nothing a Gate 1 sign-off needs lives only in a slice file.
- **L9** What a crafted commit can still slip past CI: arbitrary JSON in this run's run.json. It is data read by `recordBase`/`chainGuard` and the deck, never by CI or the suite; record commits already land unchecked today (0201 L5). Stated in ADR 0273.
- The run's ADR is `docs/adr/0273-land-again-kept.md` (ADR 0273), amending ADR 0201 L5.

## 6. Assumed decisions

- **A1** QA environment: the repo suite plus a real `pilot land` conflict, resolution, run.json commit and `Land again` in a throwaway repo with a local bare origin (host faked or none). Default taken. Trade: does not show GitHub skipping CI on a conflicting PR, nor the PR reading merged. Rejected: a throwaway GitHub repo (account write, Actions minutes). Asked: itm_c22f4997cf1e.
  Answer: "Local throwaway repo", the default as written.
  Verdict: stands — the user chose "Local throwaway repo" on itm_c22f4997cf1e
- red team: walked S1's behaviour 1 against `land.mjs:257-263`: `provenTree` would still read the tip and find no jobs; L7 added so both read C.
- red team: S2 alone lands nothing on blocking-bar's graph, since attempt 3 reads the pushed record commit's `none` first; S1 is the skeleton and S2 comes after it (both own `land.mjs` anyway).
- red team: `ofSource` recurses through nested resolutions (c2f60768 inside 06a866f6); `stale(p2)` on a resolution commit is false (not an ancestor of `source`), so only the chain's bottom feature commit is tested. Pinned in S2 behaviour 2.
- red team: the prepared trial merge (`mergeIntoPilot` `push: false`) is resumed by the same path; re-parenting it is harmless (no human work) and saves a merge.
- red team: a deck write after `commitRecords` in the same attempt leaves run.json dirty; it misses that landing, as today. Not widened.

## 7. Out of scope

- Stopping the deck from writing run.json during a landing; making GitHub run CI on a conflicting PR.
- `pilot checks --wait` (the lander's wait) on a record-only tip; land's own read decides.
- gate2's posted `checks` line (`deck/gate2-checks.mjs`), checked at the gate2's own sha.
- `principles.md` and other generated files.

## 8. Slices

Width 1; longest stem 2

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | A record-only tip lands on its checked commit's green | 2, 3, 5 | `scripts/checks.mjs`, `scripts/land.mjs`, `scripts/test/checks.test.mjs`, `scripts/test/land-checks-record.test.mjs` (new), `docs/adr/0273-land-again-kept.md` (new), `docs/adr/0201-ci-gate.md` | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |
| S2 | Land again keeps the lander's resolution past a record commit | 1, 4 | `scripts/sync.mjs`, `scripts/land.mjs`, `scripts/test/land-conflict.test.mjs`, `scripts/test/sync-resume.test.mjs` | S1 (`scripts/land.mjs`, `runRecordOnly`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S2](slices/S2.md) |

S1 is the walking skeleton: the record-only seam from git through the checks reader to a landing that is not refused.

## 9. Acceptance evidence

1. In a throwaway repo, a landing conflicts; the lander's resolution is committed; run.json is committed on feat and left dirty; `pilot land` lands the resolution, pilot's `shared.txt` is the lander's, feat is in pilot (spec 1).
2. A record-only tip over a green parent lands, its line naming both shas (spec 2).
3. The refusal table: 11 rows refused (spec 3).
4. A code commit after the resolution re-merges as today (spec 4).
5. The ADR amends 0201 L5 (spec 5).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 2, 3, 5 |
| S2 | planned | – | – | – | S1 | 1, 4 |
| land-again-kept | planned | feat/land-again-kept | – | – | S1, S2 | 1-5 |
