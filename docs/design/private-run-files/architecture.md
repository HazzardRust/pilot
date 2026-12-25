# Private run files

Ticket itm_2318753690b8. Grilling level: Functionality, **assumed**: the question closed on its default after 20 minutes with no answer. QA runs on copies only, assumed the same way (A6).

## Overview

- **What changes**: Pilot's plans, notes and run records move out of your repositories into a private folder of its own. Pull requests carry a short summary instead of the whole spec.
- **Why**: Those files hold personal paths and private remarks, and they were being committed into a production codebase.
- **What you'll notice**: New work leaves no plan files behind. A change holding a personal path or email address is stopped, with its line named. One command clears out the files already there.
- **Can it be undone**: Two-way door for new work. Old commits still hold the old files. It affects every repository you use pilot on.

## 1. Problem

Pilot commits its plans, slice files, briefs, notes and run records into the user's repositories. In a production codebase
that publishes personal paths, an email address and the user's own words. Their words: "we only want to commit docs for
other people's reading, our own personal stuff should stay separate."

## 2. Spec

| # | Behaviour | Evidence and bar |
|---|---|---|
| 1 | A new run's plan, slice files, brief, notes, principles report and run record live in a private folder of pilot's own | run: a scratch run from planning to landing has 0 paths under `docs/design` in every commit of every branch it pushed, not only the tips |
| 2 | Every agent opens them from any worktree, by one command that prints the folder | run: architect, implementer, reviewer and QA each open the plan, 4 of 4; test: 0 files outside a named list of old-run readers expect `docs/design` |
| 3 | The deck shows a plan, its slices and its run record as today | look on a scratch deck: 3 views, Gate 1, Gate 2 and a session resumed after a clear |
| 4 | A signed plan stays readable as signed, and a later change is seen (practitioner: release engineer) | test: edited, edited and saved, deleted: 3 of 3 reported on the ticket, and the signed text still reads back byte for byte |
| 5 | Decision records and documents for others are still committed. A personal path or email address in what pilot adds is refused, naming file and line (practitioner: secret-scanning engineer) | test: 3 kinds (user folder, temp folder, address) in 3 places (file, commit message, PR text): 9 of 9 refused, a clean one passes |
| 6 | One command per repository moves finished runs' files into the private folder and removes them, by a PR the user merges. It leaves runs in progress alone and says old commits still hold the files | run on a copy: 0 finished folders left, every file byte-equal in the private folder, the live run's folder untouched |
| 7 | The private folder survives losing a worktree, and `pilot store export` and `import` carry it, earlier versions included | test: export and import into an empty folder: 0 differing files, and an earlier signed version still reads |
| 8 | Private everywhere: no repository setting turns committing back on | read: 0 settings for it |
| 9 | A run planned the old way finishes the old way | test: an old-style signed plan goes from its grant to its landing with 0 refusals |
| 10 | Integrating, landing and the release note work when the branch holds no plan, and when it holds no commit yet | run: the scratch run of line 1; test: a feature branch equal to its base is signed off with 0 refusals, and its 1 PR opens at the first commit |
| 11 | What other people see on a PR is a short summary: what changes, why, what they notice, how it was checked. No spec table, ticket ids, evidence lines or QA table (practitioner: maintainer of a shared codebase) | test: a PR body, QA's comment and a slice commit built from a plan with a marked private remark hold 0 copies of it |

Raw material: this repository's own 237 committed run folders, and a month of its commits. Outside confirmation: git's own
object check on the private folder, and a real PR in a throwaway repository read by eye.

### 2.1 Edge cases

| # | Spec | Category | Case | Where it shows | What it says | What they can do next | Slice | Evidence |
|---|---|---|---|---|---|---|---|---|
| E1 | 1, 2 | more than one at once | Two agents save at the same moment, from two worktrees | the command's output | both print a version; neither is lost | nothing | S1 | test |
| E2 | 1 | interrupted mid-action | A save is killed holding the lock | the next save | it takes over a dead process's lock and saves both | nothing | S1 | test |
| E3 | 2 | old data or an older version | A slug already planned under `docs/design` in the checkout | `pilot plan dir` | that folder, not a new one | carry on the old way | S1 | test |
| E4 | 2 | more than one at once | Two clones of one repository | `pilot plan dir` | the same folder in both | nothing | S1 | test |
| E5 | 2 | unsupported input | The repository was moved, or its address changed | `pilot plan dir` | the same folder, by the key kept in the repository's own git config | nothing | S1 | test |
| E6 | 3 | empty | A gate1 whose plan version is missing or unreadable | the refused post | which version, and to run `pilot plan save` | save and post again | S2 | test |
| E7 | 4 | failure halfway | The private folder is gone when the plan is checked | the ticket | "Signed plan cannot be read" and the folder | import a backup | S3 | test |
| E8 | 4 | repeated | The same change is seen at each check | the ticket | one line, not one per check | read it once | S3 | test |
| E9 | 5 | unsupported input | A public support address belongs in a readme | the refused push | the file, the line and one command that allows it | run the command | S6 | test |
| E10 | 5 | at and past a limit | A change of more than 50 hits | the refused push | the first 50 and how many more | fix and push again | S6 | test |
| E11 | 6 | more than one at once | A run starts or is unfinished while the command runs | the command's output | the folder left, and why | run it again later | S8 | test |
| E12 | 6 | repeated | The command runs twice | the command's output | nothing left to move, or the PR already open | merge the PR | S8 | test |
| E13 | 6 | failure halfway | A copied file does not read back equal | the command's output | the file; nothing removed, no PR | run it again | S8 | test |
| E14 | 7 | old data or an older version | A bundle written before this lands | `pilot store import` | the deck's threads come in; no plans in the bundle | nothing | S7 | test |
| E15 | 7 | unsupported input | The private folder has a remote, or someone pushes from it | the push, or the next save | "private plans are never pushed" | remove the remote | S1 | test |
| E16 | 10 | empty | The feature branch has no commit of its own at Sign off | the ticket | no PR yet; it opens at the first commit | nothing | S5 | test |
| E17 | 11 | empty | QA's comment has no plain opening line | the refused post | that the opening is what others read | write it and post again | S5 | test |
| E18 | 9 | interrupted mid-action | A signed old-style plan is waiting when the update lands | the ticket | nothing new | carry on | S3 | test |

None found: 8; it adds no behaviour of its own.

## 3. Findings

Read at `origin/hazzardrust-pilot` f1eaf935. Probes and their output: [notes.md](notes.md).

- **Git is the proof in every plan reader** (F1): `assertVerdicts` (`deck/lineage.mjs:92`), `planAt` (`deck/gate2-evidence.mjs`), `ownedAt`, `planChanges`, `fileAt` (`deck/recut.mjs`), `syncFeaturePr` (`scripts/feature-pr.mjs:171`), `whatChanges` (`scripts/release.mjs:66`). Each reads `<sha>:<artefact>` in the user's repository.
- **The committed run record is a mirror** (F2): `mirrorRecord` (`deck/server-tools.mjs:214`) writes `run.json` and `principles.md`; the deck store holds the original (ADR 0028). `integrate` reads the base and trailers back from the file (`recordIn`), and so does `land` (`recordBase`).
- **One git folder needs a lock** (F3): 8 writers, 96 saves. Plain `git add` and `commit`: 29 commits, 82 saves failed. Under a lock: 96 commits, 0 failed, 78 s in all on a loaded machine, so about 0.8 s a save.
- **A branch equal to its base works today** (F4): `pilot test --since` on it is green (616 pass), `pilotLineage` answers tip and 0 copies, and `syncFeaturePr` answers `already on` and opens no PR until a commit exists. `classify` calls such a branch merged once its worktree has moved, so a stage prune could remove it: S4 pins it.
- **What is published today** (F5): the PR body holds the overview, the whole of §2, the slice table and the footer; QA's comment its full table; each slice commit `Evidence:`, `Review:` and `Reviewed-by:` lines.
- **The check rarely misfires** (F6): over a month, 117,746 added lines and message lines, A2's rules hit 3 lines, all the user's own name in test code; 0 real addresses.
- **A portable name for a repository exists for audits** (F7): `directoryFor` (`deck/audit.mjs`) keys on the path, so two clones differ. Not reused.
- **Four tests need committed plans** (F8): `deck/test/scratch-seed.test.mjs:73`, `deck/test/gate2-edge-rows.test.mjs:13` and `scripts/test/edge-cases.test.mjs:14` read one; `scripts/test/vocabulary-guard.test.mjs:71` asserts that some exist. The whole suite on a copy with `docs/design` removed: these 4 fail, 6940 pass. 2192 files, 237 folders, 17 MB. 207 decision records name a plan by its path, 192 of them in their `paths:` header; 0 hold a clickable link. `scripts/adr-index.mjs:18` is the only code that reads `paths:`, and it checks that the key is there, never that the file is.
- **Live old-style runs** (F9), read off the open tickets: 6 signed plans here and 2 in other repositories, every artefact under `docs/design/`.
- **Shared scripts that name the plan path and do not change** (F10): `scripts/checks.mjs`, `test-ledger.mjs`, `merge-generated.mjs`, `worktree-remove.mjs`, `glossary-stale.mjs`, `glossary-diff.mjs`, `vocabulary.mjs`, `vocabulary-exempt.txt`. Each handles a committed run file, and a private run has none, so each serves old-style runs only. S9's `OLD_RUN_READERS` lists them with the reason.
- **Unconfirmed**: that a git bundle of a year's plans fits the 256 MB bundle limit (17 MB of files today; S7); that no reader outside the listed files joins `<sha>:<artefact>` in the features not yet landed (S9's test).

Seams, after the deepening pass:

| Seam | Interface | Folded behind it | Category |
|---|---|---|---|
| Run folder `scripts/plan-home.mjs` (new) | `planHome`, `planRef`, `savePlan` | old or new run, the repository's key, the lock, git settings, the push refusal | local-substitutable (a temp folder) |
| Plan readers `deck/recut.mjs`, `deck/lineage.mjs`, `deck/gate2-evidence.mjs` | names unchanged | which repository and commit a plan is read from, by `planRef` | in-process |
| Personal check `scripts/personal.mjs` (new) | `personalHits`, `scanRange` | patterns, placeholder names, the user's own names, the allowed list | in-process |
| Host `deck/host.mjs` | `hostFor` (unchanged) | the check on every title, body and comment sent | true external |
| Clean-up `scripts/plan-move.mjs` (new) | `movePlans` | which runs are finished, copy, compare, removal, PR | local-substitutable |

Deletion test: without `plan-home` eleven files each learn two layouts and two shas. `personal` and `plan-move` pass on the same ground. No fold is needed.

## 4. Ubiquitous language

| Term | Meaning |
|---|---|
| Run store | Pilot's private folder of run files, one git repository per user repository, under the pilot folder in `plans/` |
| Run folder | One run's files in the run store: artefact, slice files, brief, notes, principles report, `run.json` |
| Plan version | The run store commit a plan was saved as; a gate1 and a signed plan name it `planVersion`, never `sha` |
| Code sha | A commit in the user's repository; the field stays `sha` |
| Old-style run | A run whose artefact path starts `docs/design/`; its files stay committed until it ends |
| Personal text | A user folder, a temp folder or a real email address |

## 5. Locked decisions

The run's ADR is `docs/adr/NNNN-private-run-files.md`; it amends ADR 0028 and 0037.

- **L1** The run store is a folder of its own: `<pilot folder>/plans/<repository key>/<slug>/`, one local git repository per user repository. Agents read, search and edit plain files. Rejected: the new deck database (no search or edit); plain files with stored hashes (rebuilds git); gitignore in the repository (lost with a worktree; the proposal refused it).
- **L2** `planHome` is the one place that tells an old-style run from a new one. The artefact path decides: `docs/design/` is old, `plans/` is new. Before a gate1 names one, a `docs/design/<slug>/architecture.md` in the checkout or on the run's branches is old. No switch, no date.
- **L3** A plan carries both: `sha`, the code sha tested, and `planVersion`. `planRef` turns a plan into the folder, commit and path to read; no reader joins them itself. An old-style plan has no `planVersion`, and reads as today. Rejected: one field with two meanings.
- **L4** `savePlan` takes a lock folder beside the index holding its pid, saves only that run's folder, and takes over a dead process's lock. Rejected: a repository per run (237 to export and guard).
- **L5** The key is `pilot.plans` in the repository's own git config; unset, it is made from the origin address without credentials, else from the path, and written there. So clones, checkouts and moves share one folder. Deleting a repository deletes no plans.
- **L6** The run store is made with its own settings: hooks path, author, no line-ending change, no signing. Its `pre-push` hook refuses, and `savePlan` refuses while a remote is set. `--no-verify` still gets past the hook alone, so both are kept.
- **L7** A changed signed plan is looked for off the main thread (ADR 0298) at the grant, at each status update and at the gate2: §2, §5, §8 and the slice files against `planVersion`. Other edits are named as reworded, as `replan` does now.
- **L8** The check runs where text leaves: before `integrate`, `handoff` and `land` push, inside the host adapter, and on an agent's own `git push` in Bash. It reads added lines only, so old text never blocks new work. Rejected: a git hook in the user's repository, which would replace theirs.
- **L9** The bundle carries each run store repository as one git bundle entry, history included; an import verifies it and puts it back under its key. An export saves unsaved files first. There is no automatic sync: the user runs export and import, as for the deck.
- **L10** The design branch stays, holding the decision record and glossary only. The feature PR opens at the first commit on `feat/<slug>`.
- **L11** The clean-up copies from git, compares bytes, then removes on a branch and opens a PR to the pilot branch. A run counts as finished only when no open ticket or unfinished record names it and no unmerged branch carries its slug; unsure is left. History is not rewritten.

## 6. Assumed decisions

- **A1** Other people see a short summary on a PR; the spec table, QA's table and evidence lines stay private. QA's comment opens with a plain note, and only that part is published. Commits keep `Reviewed-by:` and `Fixes:`.
  Level: functionality. Trade: a colleague sees less detail. Rejected: today's full spec, which no path check makes safe. Question itm_27cf4182b3f7, closed on its default with no answer.
  Verdict: stands — assumed: Short summary
- **A2** The check has two rules: in documents, messages and PR text, anyone's folder or address; in code, only the user's own. Placeholder names and example domains pass; `git config --local --add pilot.allow-text <text>` allows one.
  Level: functionality. Trade: a colleague's address in code gets through. Rejected: only the user's own everywhere. Question itm_4a4e9b0256cc, closed on its default with no answer.
  Verdict: stands — assumed: Two rules
- **A3** A plan changed after Sign off is reported on the ticket and the build goes on.
  Level: functionality. Trade: some work may follow the changed plan first. Rejected: stopping the build. Question itm_68c96ab907e5, closed on its default with no answer.
  Verdict: stands — assumed: Tell me and carry on
- **A4** The clean-up leaves decision records that name a moved plan as written, and its PR says how many there are.
  Level: functionality. Trade: 207 records here name a file that is gone from the branch; it stays in the run store and in old commits. No check fails on it (F8), and none is a clickable link. Rejected: editing 207 records that say what was true when they were written. Question itm_a1294679d527, closed on its default with no answer.
  Verdict: stands — assumed: Leave them
- **A5** No repository can opt back in to committing (line 8).
  Level: functionality. Trade: a team that wants plans in the repository cannot have them. Rejected: a setting, a second path to keep working.
  Verdict: stands — assumed: No, private everywhere
- **A6** QA runs on copies only: a scratch deck on a copy of the store, a throwaway repository, and a copy of pilot's own.
  Level: functionality. Trade: the first clean-up of a real repository is the user's. Rejected: QA on the production repository.
  Verdict: stands — assumed: Copies only

Red team:

- red team: S2 and S3 would each teach the plan readers two layouts. `planRef` is S1's; S2 and S3 only call it.
- red team: a global hooks path would switch off the refusal hook, and a global signing or line-ending setting would break or change a save. L6 sets them in the run store itself.
- red team: writing `run.json` on each status update leaves unsaved files, so an export would miss them. L9 saves first.
- red team: `git log` in the user's repository no longer holds `Review:` rows, so review statistics would read empty. S4 reads them from the run record.
- red team: the clean-up in this repository would break the four tests of F8, two of them missed by a search. S8 gives three a fixture and drops the fourth's claim that plans are committed.
- red team: a feature branch equal to its base looks merged to the stage prune (F4). S4 keeps it while its record is unfinished.
- red team: picture-first reads the signed plan by `sha` in new code. It lands first, or its reader takes `planRef`; S9's test names any that do not.

## 7. Out of scope

- Rewriting git history. Old commits, and any fork or clone, keep the old files; the clean-up says so.
- The author name and address git puts on each commit, which are the user's own git settings.
- Automatic backup or sync of the run store. Moving the deck's threads.
- A push an agent makes from PowerShell on a slice branch is caught at integrate, not at that push.

## 8. Slices

Width 5; longest stem 5 (S1, S2, S3, S4, S9). 10 slices.

| Slice | Title | Spec | Files owned | After | Reviewers | File |
|---|---|---|---|---|---|---|
| S1 | A run's files are kept and saved in a private folder | 1, 2, 8 | `scripts/plan-home.mjs` (new), `bin/pilot.mjs`, test | – | typescript | [S1](slices/S1.md) |
| S2 | A Gate 1 is posted and signed on a private plan | 3, 10 | `deck/lineage.mjs`, `deck/gate-reads.mjs`, `deck/gate2-evidence.mjs`, `deck/items.mjs`, `deck/items-bounds.mjs`, `deck/store-items.mjs`, `deck/tools.mjs`, test | S1 (`planRef`) | typescript | [S2](slices/S2.md) |
| S3 | A signed plan that changes is seen | 4, 9 | `deck/recut.mjs`, `deck/server-tools.mjs`, `hooks/lib/deck-events.js`, test | S2 (`planVersion`) | typescript | [S3](slices/S3.md) |
| S4 | A run integrates and lands with no plan in the repository | 1, 9, 10 | `deck/server-tools.mjs`, `scripts/integrate.mjs`, `scripts/handoff.mjs`, `scripts/land.mjs`, `scripts/worktrees.mjs`, `scripts/review-stats.mjs`, `deck/analytics.mjs`, `scripts/audit-spend.mjs`, test | S3 (`deck/server-tools.mjs`) | typescript | [S4](slices/S4.md) |
| S5 | A pull request says only what others need | 10, 11 | `scripts/feature-pr.mjs`, `scripts/pr-overview.mjs`, `scripts/release.mjs`, `deck/gate2-evidence.mjs`, test | S2 (`deck/gate2-evidence.mjs`) | typescript | [S5](slices/S5.md) |
| S6 | Personal text never leaves | 5 | `scripts/personal.mjs` (new), `deck/host.mjs`, `hooks/shell-write-guard.js`, `scripts/integrate.mjs`, `scripts/handoff.mjs`, `scripts/land.mjs`, tests | S4 (`scripts/integrate.mjs`) | typescript | [S6](slices/S6.md) |
| S7 | Plans go to a second computer with the deck | 7 | `deck/store-bundle.mjs`, `deck/store-move.mjs`, `docs/OPERATING.md`, tests | S1 (run store layout) | typescript | [S7](slices/S7.md) |
| S8 | One command clears old plans out of a repository | 6 | `scripts/plan-move.mjs` (new), `scripts/plan-home.mjs`, `deck/test/scratch-seed.test.mjs`, `deck/test/gate2-edge-rows.test.mjs`, `scripts/test/edge-cases.test.mjs`, `scripts/test/vocabulary-guard.test.mjs`, tests | S1 (`savePlan`) | typescript | [S8](slices/S8.md) |
| S9 | The crew works from the private folder | 1, 2 | `agents/`, `skills/`, `README.md`, `docs/architecture.md`, `hooks/context-size-guard.js`, test (each file named in its slice file) | S4 (`pilot plan` in a run), S5 (QA's opening line) | typescript | [S9](slices/S9.md) |
| S10 | A cleared session and the ticket page find the plan | 3 | `hooks/session-handoff.js`, `deck/store-runs.mjs`, `deck/view/tickets.mjs`, `deck/archive-detail.mjs`, `deck/ticket-shape.mjs`, `deck/doctor.mjs`, tests | S2 (`planVersion`) | typescript | [S10](slices/S10.md) |

Walking skeleton: S1 then S2, a plan saved in the private folder and signed on a scratch deck.

Nothing changes for a run until S9, since the crew still writes the old way before it; so a part-built branch is safe to use.

**Overlaps**, none landed. Wait means: merged into this base before the slice named starts.

| Feature | Shared files | Who waits |
|---|---|---|
| picture-first | `deck/store-items.mjs` (`planOf`), `deck/lineage.mjs`, `deck/gate2-evidence.mjs`, `scripts/integrate.mjs`, agents | picture-first waits: the user put this ticket first (25 Dec), so S2, S4, S5 and S9 do not wait. Its new code that reads the signed plan takes `planRef`, which is picture-first's work |
| self-right | `deck/items.mjs`, `deck/gate2-evidence.mjs`, `bin/pilot.mjs`, `agents/pilot.md` | S2 waits; it is part-built |
| status-line-tabs | `deck/server-tools.mjs`, `deck/tools.mjs`, `deck/store-runs.mjs`, `agents/pilot.md` | S2, S3 and S10 wait; it is building now |
| deck-in-memory | `deck/items.mjs`, `bin/pilot.mjs`, and `pilot store export` by its S6 | neither waits; the later one merges. S7's tests hold for both store shapes |
| explorer-any-command, analyst-redesign | `agents/` lines, `GLOSSARY.md` | neither waits |
| Build in layers (itm_70fd73309b49, unplanned) | `skills/vertical-slicing/SKILL.md` | it plans on this one |

S1, S7 and S8 wait for nothing.

## 9. Acceptance evidence

On a scratch deck with a copy of the store, a throwaway repository and a copy of pilot's own, in the order the user meets it:

1. Plan a small feature in the throwaway repository: `git status` and every pushed branch show no plan file; the plan opens from the private folder.
2. The Gate 1 and the ticket show the plan as today. Press Sign off, then change a spec line: the ticket says the plan changed and names §2.
3. Clear the session: the next one names the plan's folder and carries on.
4. The pull request in the throwaway repository: a short summary, and QA's short note.
5. Commit a file with a personal path and push: refused, file and line named.
6. Export, import into an empty folder, open an earlier signed plan.
7. Run the clean-up on the copy of pilot's repository: read its PR, and see the unfinished run still there.

## 10. Status table

| Slice | State | Branch | PR | Worktree | After | Spec |
|---|---|---|---|---|---|---|
| S1 | planned | | | | – | 1, 2, 8 |
| S2 | planned | | | | S1 | 3, 10 |
| S3 | planned | | | | S2 | 4, 9 |
| S4 | planned | | | | S3 | 1, 9, 10 |
| S5 | planned | | | | S2 | 10, 11 |
| S6 | planned | | | | S4 | 5 |
| S7 | planned | | | | S1 | 7 |
| S8 | planned | | | | S1 | 6 |
| S9 | planned | | | | S4, S5 | 1, 2 |
| S10 | planned | | | | S2 | 3 |
| Private run files | planning | | | | | 1-11 |
