# landing-fixes: implementer brief

## Repository

C:\Users\jrylk\Projects\pilot (the shared checkout; never work in it)

## Base

`feat/landing-fixes`, cut from `hazzardrust-pilot`. S1, S2, S5 and S6 start after self-right (itm_820462de450e) has landed and been merged into it.

## PR target

None for a slice: a slice is a pushed branch integrated into `feat/landing-fixes`. The feature PR targets `hazzardrust-pilot`.

## Remote

Remote: origin

## Gate command

pilot test

- Run `npm ci` in a new worktree first.
- Only the gate sets `PILOT_BRANCH`, so a bare `node --test` fails falsely on landing tests. For named files use `node scripts/gate.mjs <files>`.
- Run `node scripts/glossary.mjs check GLOSSARY.md` before the gate.
- A file over 800 lines fails the gate: items 799, store-items 798, integrate 792, server-tools 787 (counted at f1eaf935).

## Known flaky tests

- run-look's "a start with no deck reports in after the bound": failed once on ubuntu CI and passed on rerun; cause not confirmed.

## Commit trailer

Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>

## PR footer

🤖 Generated with [Claude Code](https://claude.com/claude-code)

## Live root

C:\Users\jrylk\.claude\pilot\live untrusted

## QA environment

Copies only: a scratch deck and a throwaway repository; nothing is pushed to GitHub.

## PR titles

- Slice: `feat(landing-fixes): S1 a retried landing takes a free number`
- Slice: `feat(landing-fixes): S2 a landing raises its own process cap`
- Slice: `feat(landing-fixes): S3 a reply wakes the waiting lander`
- Slice: `feat(landing-fixes): S4 the lander's gate installs packages first`
- Slice: `feat(landing-fixes): S5 each test run has its own 30 minutes`
- Slice: `feat(landing-fixes): S6 the thread says which test run it is on`
- Slice: `feat(landing-fixes): S7 a record-only commit waits for no repeat of the checks`
- Fix round: `fix(landing-fixes): <what>`
- Feature: `feat(landing-fixes): a landing settles its own small faults`
