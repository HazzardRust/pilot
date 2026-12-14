# Standing brief: deck-shows-every-ask

## Repository
`C:/Users/jrylk/Projects/pilot`. It is the shared checkout; never work in it.

## Base and PR target
The base is `hazzardrust-pilot` (a5741938 at the plan). `feat/deck-shows-every-ask` is cut from `design/deck-shows-every-ask`. When the base moves, `feat/deck-shows-every-ask` follows by a plain `git merge origin/hazzardrust-pilot`, never by rebasing a pushed branch. The feature PR targets `hazzardrust-pilot`, and its body says `Closes #235, closes #254`. A slice is a pushed branch `slice/deck-shows-every-ask-s<n>` in the worktree `pilot-deck-shows-every-ask-s<n>`, made with `pilot worktrees add --run deck-shows-every-ask`. A fresh worktree has no node_modules, so run `npm ci --ignore-scripts` there before the first test.

## Remote
Remote: origin

## Gate
`pilot test` (`npm test`, `node scripts/gate.mjs`) runs past the 600 s tool timeout, so run it with `run_in_background`. `npm run test:changed` is the slice selection. A Rune slice also runs `cargo test --locked --manifest-path deck/rune/Cargo.toml`; cargo is at `~/.cargo/bin`. Never touch the user's deck on port 4321: a scratch deck uses a temp `PILOT_DECK_DIR` and its own port.

## Known flaky tests
- `evidence-mutation` times out in the full gate and passes alone.
- `the cap holds` hits its 60 s timeout under load in a full integrate run.
- Rust `queue::a_failed_post_comes_back_through_settle` on windows-latest; Rust tests can race cargo deleting temp dirs under `target/` (ENOENT).
- The `deck_post gate2` test fails when run alone under `node --test` without a pilot branch or gh auth, and passes under `pilot test`.

## Commit trailer
```
Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFrq2uAPjwVchxtJo8D
```

## PR footer
```
🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFrq2uAPjwVchxtJo8D
```

## Live root
```
C:\Users\jrylk\.claude\pilot\live untrusted
```

## PR titles
- A slice: `feat(deck-shows-every-ask): S<n> <title>`, the title lower-case first.
- A fix round: `fix(deck-shows-every-ask): <what>`.
- The feature PR: `feat(deck-shows-every-ask): walkthroughs in small steps, read as typed`.
