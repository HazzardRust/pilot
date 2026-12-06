# land-pulls-main: a landing brings main into the pilot branch first

Ticket `itm_f9078a8ccf50` · base `feat/handoff-trace` (cdd453aa) · proposal `itm_487d6aa1c036` · ADR NNNN (`docs/adr/NNNN-land-pulls-main.md`)

## Overview

- **What changes**: Every landing first takes in whatever main has gained, then lands the feature. A clash with main stops the landing there.
- **Why**: A feature could land cleanly on the pilot branch and still clash with main, and that clash only showed up at the release, where it was hardest to untangle.
- **What you'll notice**: The release request to main stays free of clashes. A landing may now stop on a clash with main, and it is resolved there, before landing again.
- **Can it be undone**: Two-way door; reverting the change restores today's landing, and it touches only how features reach the pilot branch.

## 1. Problem

Features land on the pilot branch, and main receives them only through the release PR. When main moves (a hotfix,
another device's release) after the pilot branch last took it, a feature lands cleanly on the pilot branch and still
conflicts with main; the conflict surfaces at the release PR, where the user untangles it. The user: "i think the
pilot branch needs to pull from main during landing, to prevent something from landing with merge conflicts with
main". Today main enters the pilot branch only through `pilot sync`, at a ticket's take or by hand.

## 2. Spec

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | A landing whose main holds a commit the pilot branch lacks merges main into the pilot branch first, then the feature, and prints `synced <pilot> <sha7> (main@<sha7>)…` above the landed line. | Test, main 1 commit ahead: after `land`, `merge-base --is-ancestor origin/main origin/<pilot>` exits 0; the pilot branch's first-parent chain gains exactly 2 merges, `Merge main into <pilot>` then `Merge feat/x into <pilot>`. |
| 2 | A conflict with main stops the landing before anything is pushed: exit 3, `NOT landed: main@<sha7> conflicts with <pilot> in <paths>; the lander resolves in <checkout>-sync`. | Test: exit 3, the line matched; origin's pilot branch and origin's `feat/x` read the same SHA before and after (2 asserts). |
| 3 | Land again, after the lander commits the resolution in that kept dir, resumes it and lands both. | Test: exit 0; pilot branch holds main and the feature; the `-sync` dir is gone (3 asserts). |
| 4 | A main merge whose tests are red stops the landing: `NOT landed:` naming main red, the pilot branch unmoved. | Test: exit 1, pilot branch SHA equal before and after. |
| 5 | Main merged and pushed, then the feature red or conflicting: the pilot branch keeps main, as a take's sync would, and the output shows the synced line above `NOT landed`. | Test: origin's pilot branch holds main and not the feature; stdout has both lines, in that order (3 asserts). |
| 6 | Main already contained (an ancestor, or a merge that changes no file): the landing is as today, no extra line, merge, test run or push. | The existing land suite (16 files calling `land`) green with no fixture edit; `land-pin.test.mjs`'s printed output pin unchanged; at most 1 git spawn added (bar 27 → 28, *assumed* A5). |
| 7 | *practitioner: release engineer running a merge queue* — after a real landing, the release PR pilot → main reads mergeable on the host. | QA: `gh pr view <release> --json mergeable` reads `MERGEABLE` after 1 live landing, 0 conflicting files. |
| 8 | The docs say it: help text, operating table, lander, ADR. | Read: `bin/pilot.mjs` help, `docs/OPERATING.md` rows, `agents/pilot-lander.md`, the ADR say a landing merges main first and that a `-sync` kept dir is landed again like a `-land-` one: 4 files, each read. |

Lines 1, 2 and 3 are the ticket's draft lines, sharpened; 3-8 were proposed to `main` and accepted as *assumed*
pending A1. It cannot mean here: main merged into `feat/<slug>` (ADR 0167 removed that line; a feature never takes
pilot or main), or a rebase of the pilot branch.

## 3. Findings

- `scripts/land.mjs` `land()` → `catchUp` (fetches origin) → `landCaughtUp`: `chainGuard`, `checksGate`, `provenTree`
  (base: the pilot tip), `commitRecords`, `pushFeature`, `retargetOwn`, then the `mergeIntoPilot` loop with one retry
  on a rejected push. No step touches main. Conflict lines go through `conflictLine` (`scripts/merge-generated.mjs:57`).
- `scripts/sync.mjs:288` `sync()` already merges main into the pilot branch: fetches origin and the run remote, reads
  `remoteDefaultBranch`, returns `already has` when main is an ancestor or the merge is tree-identical, else
  `mergeIntoPilot(side: 'ours', since: pilotTip)`, keeping `<checkout>-sync` on a conflict and resuming a committed
  resolution there (`resume`). Its errors read `NOT synced:`.
- `mergeIntoPilot` (`scripts/sync.mjs:61`) removes the kept dir once its push succeeds; it re-checks ancestry itself.
- The deck reads the kept dir from any exit-3 line's tail (`LANDER_LINE`, `deck/store-items.mjs:479`) and Land again
  accepts any worktree of the repository (`keptWorktree`, `deck/landing-replies.mjs:27`): no `-land-` prefix needed.
- ADR 0167 (2026-10-19) made `pilot land` run no sync because each merge was a conflict, a suite run and a push race;
  ADR 0200 and ADR 0231 kept that line. `bin/pilot.mjs:132,139` and `docs/OPERATING.md:29-30` state it.
- `scripts/test/land-pin.test.mjs` pins one landing's output and its git spawns (bar 27). Measured here under bare
  `node --test`: 30, red on the base and on `origin/hazzardrust-pilot` alike; CI's gate is green on it at cdd453a (its
  red is the glossary test). The count depends on the environment the gate sets.
- The base's CI red is `the repository's glossary is clean`, not on this path.

**Seams** (deepening pass: `land` and `sync` pass the deletion test, each hiding a multi-step git protocol; the thin
`main()` CLIs stay; nothing folds):

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| `land` (`scripts/land.mjs`) | `land(opts) -> result`, `main(argv, inject)` | the main step, run before the feature merge | local-substitutable (git in temp repos) |
| `sync` (`scripts/sync.mjs`) | `sync({ cwd, git, test, keep, fetched }) -> { sha, merged, line }` | nothing new; `fetched` skips its second fetch | local-substitutable |
| `mergeIntoPilot` | unchanged | – | local-substitutable |
| `conflictLine` / `LANDER_LINE` | unchanged; the deck's parse of an exit-3 line | – | in-process |

## 4. Ubiquitous language

- **Main step**: the part of a landing that merges main into the pilot branch before the feature merge.
- **Contained**: main is an ancestor of the pilot branch, or merging it would change no file.
- **Sync dir**: `<checkout>-sync`, the worktree a main conflict is kept in, whether a take's sync or a landing made it.

## 5. Locked decisions

- **L1** The user's ask, Yes pressed on `itm_487d6aa1c036` with its costs named: every landing gains a fetch and a
  merge check, and a main conflict blocks a landing that would land today.
- **L2** The run's ADR is `docs/adr/NNNN-land-pulls-main.md`, amending ADR 0167's "`pilot land` runs no sync" line
  (and its restatement in ADR 0083's amendment); the landing numbers it.

## 6. Assumed decisions

- **A1** Merge main inside the landing (default), rather than the landing only refusing and naming `pilot sync`.
  Trades: a second, selected, test run and a second pilot push when main moved. Asked by the pilot: `itm_72ce83927e8d`.
  Verdict: stands — assumed: Merge in the landing, itm_72ce83927e8d open
- **A2** The main step is `sync()` called from `land`, not one worktree merging main then the feature under one suite
  and one push. Trades: two pushes when main moved, and pilot keeps main when the feature then fails (spec 5). Gains:
  `sync`'s keep, resume and lander path, already parsed by the deck, unchanged. Rejected: the combined merge, which
  would make `mergeIntoPilot` and `resume` handle two sources.
  Verdict: stands — reuses the keep and resume path the deck already parses; no queued ticket asks for a combined merge
- **A3** The main step runs after `chainGuard` and the checks gate, before the record commit and the feature push, so
  a main conflict pushes nothing (spec 2). Trades: a refused chain or red checks never takes main. Rejected: first
  step after `catchUp`, which would push main for a landing then refused on checks.
  Verdict: stands — a main conflict pushing nothing is what the user asked the landing to guarantee
- **A4** A rejected push of the main merge (pilot moved) refuses the landing: `NOT landed: <pilot> moved during the
  main step; run pilot land again`, nothing else pushed. Rejected: a retry loop beside the feature merge's, more code
  for a race seen rarely.
  Verdict: stands — a refusal naming Land again is the smaller change, and the lander already re-runs a landing
- **A5** The contained path adds at most 1 git spawn: `sync` takes `fetched: true` (no second fetch), and checks
  ancestry before reading the checkout. `land-pin.test.mjs`'s bar moves 27 → 28 with the reason in its comment.
  Rejected: holding 27 by trimming another step, which is scope creep.
  Verdict: stands — one git spawn on the contained path keeps spec 6; the pin moves with it
- **A6** Grilling depth is forks (`itm_fdf98c05e036`, unanswered); A2-A5 are not forks and are not posted.
  Verdict: stands — assumed: forks, itm_fdf98c05e036 open
- **A7** A landing's main conflict is kept in the same `<checkout>-sync` a take's sync uses: either command resumes
  it. Rejected: a per-run `-sync-<slug>` dir, two dirs for one merge.

red team: S1's first behaviour walked against `land-repos.mjs`: `repos(t,'x')` leaves main an ancestor of the pilot
branch, so the 16 existing files take the contained path; `assertPushable` already calls `remoteDefaultBranch` on the
landing's view, so `sync`'s read is cached (`oncePerRunner`). Found: the spawn pin (A5) and the second fetch (A5);
the deck's Land again needing a `-land-` dir (none: `keptWorktree` is generic); `mergeIntoPilot` re-checking
ancestry, a duplicate spawn S1 removes by returning early in `sync`. No seam is half-built by two slices: S2 only
words what S1's step throws.
  Verdict: stands — one kept dir for both sync paths; the queued Land again ticket itm_a0a4651d4703 meets it by drift handling

## 7. Out of scope

Refusing a gate2 whose feature conflicts with main (the deck's `cleanOnPilot` reads the pilot branch only); merging
main into `feat/<slug>`; a retry loop on the main step (A4); the base's red glossary test; the land pin reading 30
outside the gate.

## 8. Slices

Width 1; longest stem 2

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | A landing brings main into the pilot branch first | 1, 4, 6 | `scripts/land.mjs`, `scripts/sync.mjs`, `scripts/test/land-main.test.mjs` (new), `scripts/test/land-pin.test.mjs` | – | typescript | [S1](slices/S1.md) |
| S2 | A main conflict stops the landing for the lander, who lands it again | 2, 3, 5, 7, 8 | `scripts/land.mjs`, `scripts/test/land-main-conflict.test.mjs` (new), `bin/pilot.mjs`, `docs/OPERATING.md`, `agents/pilot-lander.md`, `docs/adr/NNNN-land-pulls-main.md` (new) | S1 (`scripts/land.mjs`, the main step) | typescript, security | [S2](slices/S2.md) |

S1 is the walking skeleton: a real `land` in temp repositories takes a real main commit through `sync` onto the
pilot branch.

## 9. Acceptance evidence

On temp repositories, then one live landing:

1. Main one commit ahead: `pilot land` prints the synced line, then the landed line; the pilot branch holds both (1).
2. Main already in: the output reads as today (6).
3. A red main merge: `NOT landed`, pilot unmoved (4).
4. A conflicting main commit: exit 3 naming `<checkout>-sync`, nothing pushed (2); resolve and commit there, land
   again: landed, dir gone (3).
5. Main merged, feature red: pilot holds main only, both lines printed (5).
6. After this feature's own live landing: the release PR reads `MERGEABLE` (7).
7. The help, operating table, lander and ADR read the new rule (8).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | `slice/land-pulls-main-s1` | – | – | – | 1, 4, 6 |
| S2 | planned | `slice/land-pulls-main-s2` | – | – | S1 | 2, 3, 5, 7, 8 |
| land-pulls-main | planned | `feat/land-pulls-main` | – | – | S1, S2 | 1-8 |
