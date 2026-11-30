# Release on version bump

Ticket `itm_868ea02342c5` · slug `release-on-version-bump` · base `hazzardrust-pilot` at be3c77e (`pilot base`) ·
design branch `design/release-on-version-bump`

## Overview

- **What changes**: Bumping the plugin's version now builds the deck app for Windows, macOS and Linux and publishes it as a release by itself. Nobody has to start the release by hand.
- **Why**: Today a release waits for someone to press Run workflow, so a new version can ship with no prebuilt app.
- **What you'll notice**: A version bump reaching your pilot branch is followed, a few minutes later, by a published release with three downloads. Your release pull request then also carries the matching download fingerprints.
- **Can it be undone**: Two-way for the workflow, a revert restores the manual button; one-way per release, since a published download is public until someone deletes it.

## 1. Problem

The user: "so when a version bump happens, i want the executables (3) built. it should be released automatically."
`.github/workflows/rune-release.yml` builds `pilot-deck-win32-x64.exe`, `pilot-deck-darwin-arm64` and
`pilot-deck-linux-x64`, pins their sha256 in `deck/rune/release.json` and publishes `v<version>`, but only on a
manual `workflow_dispatch` (prebuilt-rune A7). No release has ever been published (`gh release list`: empty), so
0.9.12 installs have no prebuilt deck and open the HTML page.

## 2. Spec

Each line: behaviour, *evidence*, **bar**. Lines 1 and 3 are *assumed* under A1; QA's environment under A2.

1. A push to the pilot branch whose `.claude-plugin/plugin.json` version has no published release starts
   `Rune release` with event `push`. *`gh run list -w rune-release.yml --event push`;* **1 run per such push, 0
   dispatches needed**. *assumed* (A1).
2. That run builds the three executables. *The run's build jobs;* **3 green, 3 artifacts, 0 others**.
3. It publishes `v<version>`, not a draft, with exactly the 3 binaries, its tag on the bot's commit that writes
   `deck/rune/release.json` naming `v<version>` onto the pilot branch; main gets the pin through the release PR.
   *`gh release view v<v> --json isDraft,assets,targetCommitish`; `git show v<v>:deck/rune/release.json`;*
   **isDraft false, 3 assets, 3 of 3 hashes equal the assets'**. *assumed* (A1).
4. A push whose version is already released builds and publishes nothing; a push touching neither
   `plugin.json` nor the workflow starts no run. *Run list and `gh release list`;* **0 build jobs, release count
   unchanged**.
5. A re-run or dispatch for a released version changes nothing; a leftover draft of that tag is replaced, never
   duplicated. *`gh release list --json tagName,isDraft`;* **exactly 1 `v<v>`, asset ids unchanged on re-run**.
6. After the pin commit lands, the pilot branch's head carries the required `gate (ubuntu-latest)` check, so the
   release PR stays mergeable. *`gh pr checks <release PR>` on the pin sha;* **green within 30 min of publish**.
7. The release is usable: `pilot deck` from the pinned tree, in a scratch home with cargo off PATH, fetches
   `v<v>` and opens the Rune window. *The fetched file under `deck/rune/target/fetched/`;* **1 fetch, hash
   match, Rune window open**. practitioner: release engineer (the consumer's own verifier is the acceptance).
8. A push where `package.json` and `plugin.json` disagree on the version fails before any build, naming both.
   *The plan job's log;* **0 build jobs, exit 1, both versions in the message**. practitioner: release engineer
   (manifests checked for one version before tagging, as `npm version` / cargo-release do).

## 3. Findings

- `.github/workflows/rune-release.yml:9-18` triggers: `pull_request` (paths), `push` tags `rune-scratch-*`,
  `workflow_dispatch`. Tag derivation and the scratch sha check live in bash (`:119-124`); who publishes in an
  `if:` (`:146`); who commits the pin in another (`:200`) and in `persist-credentials` (`:161`).
- Publish order (`:189-216`): draft, upload 3, commit pin, retarget draft at the pin commit, publish; a failure
  deletes the draft (`:218-225`). Kept (prebuilt-rune L5).
- `scripts/rune-pin.mjs:59-85` `pinRelease({version,tag,dir})`; CLI `:87-95`; tests
  `scripts/test/rune-pin.test.mjs` (155 lines, `node:test`). `deck/rune-bin.mjs:34` `TAG`, `:47` `readPin`
  (ENOENT → "no Rune release is pinned").
- main ruleset 25518896: PR required, required check `gate (ubuntu-latest)` (app 15368), non-ff blocked,
  **no bypass actors**. Repo Actions: `default_workflow_permissions: read`, cannot create PRs.
  `hazzardrust-pilot` unprotected (`gh api .../branches/hazzardrust-pilot` → `protected: false`).
- `.github/workflows/gate.yml:9-17` runs on push to `'*-pilot'` and on `workflow_dispatch`. A `GITHUB_TOKEN` push
  starts no workflow (so no loop), so the pin commit gets no gate; dispatch is the documented exception.
  `pilot base` reads CI on the pilot tip ("CI pending at be3c77e").
- `scripts/land.mjs:292-293`: a landing push rejected because the pilot branch moved fetches and merges once.
- Versions: `package.json` and `plugin.json` both 0.9.12 on main and base; `scripts/bump.mjs` writes both and
  `package-lock.json`. `docs/OPERATING.md:216-224` documents the manual release.

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| `releasePlan` (`scripts/rune-pin.mjs`) | `releasePlan(input) → plan`; CLI `rune-pin.mjs plan` writing `key=value` outputs | tag derivation and scratch sha check (bash `:119-124`), publish `if:` (`:146`), commit `if:` (`:200`), `persist-credentials` expr (`:161`) | in-process |
| `pinRelease` (`scripts/rune-pin.mjs`) | unchanged | – | local-substitutable (fs) |
| publish job (`rune-release.yml`) | executes a plan: drafts, uploads, commits, publishes, dispatches gate | – (adapter over `gh`/`git`) | true external (GitHub) |

Deletion test: deleting `releasePlan` puts its decisions back in four YAML places no test reaches, so it earns its
keep; the publish job stays a thin adapter, proven by runs, not unit tests.

## 4. Ubiquitous language

- **Pilot branch**: `<owner lower-case>-pilot`, here `hazzardrust-pilot` (GLOSSARY.md).
- **Pin**: `deck/rune/release.json`, the version, tag and sha256 of each of the 3 binaries.
- **Pin commit**: the bot's commit writing the pin onto the branch the release fires on; the tag's target.
- **Release plan**: `releasePlan`'s output: build, publish, prerelease, commitPin, tag, problems.
- **Released**: a published (not draft) GitHub release named `v<version>` exists.

## 5. Locked decisions

ADR: `docs/adr/0235-release-on-version-bump.md` (ADR 0235; the landing numbers it).

- **L1** Every trigger decision is `releasePlan`'s; the workflow only executes its outputs. Rejected: more bash
  and `if:` expressions (no test reaches them).
- **L2** The rule is "unreleased", not "changed": build when no published `v<version>` exists; the push trigger is
  narrowed by `paths: [.claude-plugin/plugin.json, .github/workflows/rune-release.yml]`. Rejected: diffing
  `before`/`after` versions (a failed release is lost; `before` is all zeros on a new branch).
- **L3** On push, publish only from the pilot branch (`releasePlan` compares the ref to the owner's); dispatch
  keeps today's any-branch path as the manual fallback; a pull_request never writes. Rejected: `branches: ['*-pilot']`
  alone (any such branch would publish).
- **L4** A pin push rejected because the branch moved fetches, rebases the one pin commit and pushes once more,
  only if `plugin.json` at the new tip still names the version. Rejected: fail and wait (under L2's paths filter
  no later push would retry).
- **L5** After the pin push the publish job dispatches `gate.yml` on that branch; the publish job alone gains
  `actions: write`. Rejected: leave the pin commit unchecked (release PR blocked, `pilot base` "CI pending").
- **L6** Before `gh release create`, the publish job deletes any draft named `v<version>`. Rejected: refuse on a
  draft (a cancelled run would need a human).
- **L7** prebuilt-rune L1, L5, L6, L7, A1, A8, A9 stand unchanged; A7 (manual dispatch, a timeout default) is
  superseded by the user's ask.

## 6. Assumed decisions

- **A1** Fire on the pilot branch, not main (itm_3d8eb4e20668). Default: push to `hazzardrust-pilot`; bot commits
  the pin there; main gets it with the release PR. Trades main lacking the prebuilt deck until the user merges.
  Rejected: fire on main with GitHub Actions as a bypass actor on ruleset 25518896 (human step; a workflow token
  could push to main without PR or gate).
  Assumed: closed by the deck's 20-minute timeout, not by the user; default stands, unconfirmed.
  Verdict: stands — no setting change; main keeps its ruleset with no bypass actor
- **A2** QA environment (itm_7bee721e0e1f). Default: before Gate 2, `releasePlan` tests and the PR's build+pin run
  (no public write); the first real release, v0.9.12, fires at landing on `hazzardrust-pilot` and QA reads that
  run, spec 6-7, and the next push for spec 4. Trades a publish-path bug surfacing after sign-off, fixed by a fix
  run. Rejected: dispatching the feat branch before Gate 2 (public v0.9.12 from an unsigned branch, pin on a feat
  branch). Assumed: closed by the deck's 20-minute timeout, not by the user; default stands, unconfirmed.
  Verdict: stands — nothing public before the user's Gate 2 press

- **A3** Grill depth (itm_930e2e64a8b9): *forks*. Assumed: the deck closed the thread itself after 20 minutes with
  no answer from the user. Trades fewer questions for more defaults the user never confirmed. Rejected: grilling
  every branch.

red team: attacked S2's first behaviour against `rune-release.yml`. (1) Drafts are invisible to a
`contents: read` token, so a plan-job lookup cannot see a leftover draft and the publish job would create a
duplicate: moved the draft check into the publish job (L6). (2) The landing push and the run record commit race
the pin push; with L2's paths filter a non-ff failure would never retry: added L4. (3) The pin commit would leave
the release PR without its required check: added spec 6, L5 and S3. (4) Paths filters are not evaluated for tag
pushes, so `rune-scratch-*` keeps working; S2 proves it with one scratch push only under A2's other answer, else
reads the docs line (S2 Misses).
  Verdict: stands — forks, assumed by the deck's timeout

## 7. Out of scope

Releasing from main; a release on the bump PR before merge; signing (prebuilt-rune A5); more targets (A8);
release notes beyond today's one line; deleting old releases; changing `scripts/bump.mjs`.

## 8. Slices

Width 1; longest stem 3. All three own `rune-release.yml`, so they run in a line.

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | Every release decision comes from one tested plan | 2 | `scripts/rune-pin.mjs`, `scripts/test/rune-pin.test.mjs`, `.github/workflows/rune-release.yml`, `docs/adr/0235-release-on-version-bump.md` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |
| S2 | A bump pushed to the pilot branch publishes its release | 1, 3, 4, 5, 7, 8 | `scripts/rune-pin.mjs`, `scripts/test/rune-pin.test.mjs`, `.github/workflows/rune-release.yml`, `docs/OPERATING.md` | S1 (`releasePlan`, workflow) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S2](slices/S2.md) |
| S3 | The pin commit gets its gate | 6 | `.github/workflows/rune-release.yml` | S2 (publish job) | `pilot:security-reviewer` | [S3](slices/S3.md) |

## 9. Acceptance evidence

In the order the user meets it: the feature PR's `Rune release` run green with 3 artifacts and a plan summary
(spec 2); the landing on `hazzardrust-pilot` followed by a `push` run (spec 1) publishing v0.9.12 with 3 assets
and a pin commit on the branch (spec 3); the release PR's checks green on that pin commit (spec 6); `pilot deck`
in a scratch home opening the Rune window from the fetched binary (spec 7); the next push to the branch starting
no build (spec 4); a re-run ending with one v0.9.12 and unchanged assets (spec 5); a plan test refusing a version
mismatch (spec 8).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 2 |
| S2 | planned | – | – | – | S1 | 1, 3, 4, 5, 7, 8 |
| S3 | planned | – | – | – | S2 | 6 |
| Release on version bump | planned | feat/release-on-version-bump | – | – | S1, S2, S3 | 1-8 |
