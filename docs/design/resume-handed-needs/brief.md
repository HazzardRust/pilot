# Standing brief: resume-handed-needs

## Repository
`C:/Users/jrylk/Projects/pilot` (shared checkout, never work in it).

## Base and PR target
Base `feat/resume-handed-needs`, cut from `design/resume-handed-needs` on `origin/hazzardrust-pilot` (60573486). The feature PR targets `hazzardrust-pilot`. Slice branches `slice/resume-handed-needs-s<n>` in worktrees `pilot-resume-handed-needs-s<n>`, made with `pilot worktrees add --run resume-handed-needs`; `npm ci` before the first test. When the base moves, `git merge origin/hazzardrust-pilot`, never a rebase of a pushed branch. S4 starts only once smaller-start-prompt (`itm_dc8b67e26cd8`) has landed on `hazzardrust-pilot` and been merged into `feat/resume-handed-needs` (A2).

## Remote
Remote: origin

## Gate
`npm test` (`node scripts/gate.mjs`), past the 600 s tool timeout: run it with `run_in_background`; `npm run test:changed` is the slice selection, `npm run test:quiet` the full gate with a quieter reporter. `node --test scripts/test/vocabulary-guard.test.mjs` on its own before pushing. Small-diff limit 400 changed lines per slice: past it, stop and tell main. Never touch the user's deck on port 4321 or its store (`C:/Users/jrylk/.claude/pilot/deck.json`, read-only for the recount): a scratch deck uses a temp `PILOT_DECK_DIR` and its own port.

## Known flaky tests
- Rust `thread::the_kind_line_holds_in_the_real_window`.
- `scripts/test/evidence-mutation.test.mjs` "the cap holds": timed out once at 60 s under load.
- `deck/test/gate1-lineage.test.mjs` is red locally without gh auth.
- The spawn-count ceilings in `scripts/gate.mjs` are tight.
- `deck/test/usage.test.mjs` "in 2 hrs"; `hooks/test/inbox.test.js:1439` gate-wait on Windows.

## Commit trailer
```
Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFqquige3AMug6Bhovd
```

## PR footer
```
🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFqquige3AMug6Bhovd
```

## Live root
C:\Users\jrylk\.claude\pilot\live untrusted

## QA environment
A scratch repo and a scratch deck on a temp `PILOT_DECK_DIR` from the feature worktree's `bin/pilot.mjs`; one real hand-off (`pilot handoff`, `/clear`) with a reply taken by the first session; the live store only read.

## PR titles
- Slice: `feat(resume-handed-needs): S1 a held reply reaches the next session`
- Slice: `feat(resume-handed-needs): S2 a capped read names what it left out`
- Slice: `feat(resume-handed-needs): S3 the start digests long and crew threads and lists this directory's open ones`
- Slice: `feat(resume-handed-needs): S4 the first turn reads held threads`
- Fix round: `fix(resume-handed-needs): <what>`
- Feature: `feat(resume-handed-needs): a resuming pilot is handed what it needs`
