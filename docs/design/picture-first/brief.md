# Standing brief: picture-first

## Repository
`C:/Users/jrylk/Projects/pilot`. It is the shared checkout, on `main` and older; never work or read design there.

## Base and PR target
The base and PR target is `hazzardrust-pilot` (cf8ba780 at the re-cut), as `pilot base` printed. `feat/picture-first` is cut from `design/picture-first`. When the base moves, follow it with a plain `git merge`, never a rebase of a pushed branch. A slice is a pushed branch `slice/picture-first-s<n>` in the worktree `pilot-picture-first-s<n>`, made with `pilot worktrees add --run picture-first`. A new worktree has no node_modules: run `npm ci` first.

## Remote
Remote: origin

## Gate
`pilot test`. It runs past the 600 s tool limit, so use `run_in_background`. One full run at a time on this machine, and only on the pilot's word. `scripts/gate.mjs` caps the processes a full run may start and is near its cap: new tests run in-process and start no browser. Deck `.mjs` files stay at most 800 lines (`deck/test/facades.test.mjs`); `store-items.mjs` is at 796.

## Order
S1 alone. No other slice starts before the user's pick on the trial.

## Test deck
Never the user's deck on port 4321, and no window on the desktop. `pilot deck --scratch --seed-run docs/design/deck-media/run.json` starts one; `pilot deck --stop <pid>` with the pid it printed ends it. Rune is captured with `--snap`, which opens no window.

## Known flaky tests
- `deck/test/lander-idle.test.mjs:357`, under load (being fixed on itm_e14fa8db939d).
- Rust `act_deck::alerts_land`: the scratch deck exits 1 at startup, and it passes on rerun.
- `deck/test/daemon-replace.test.mjs` 'an older deck is asked once and replaced', under load.

## Commit trailer
```
Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>
```

## PR footer
```
🤖 Generated with [Claude Code](https://claude.com/claude-code)
```

## Live root
```
C:\Users\jrylk\.claude\pilot\live untrusted
```

## PR titles
- A slice: `feat(picture-first): S<n> <title>`, the title lower-case first.
- A fix round: `fix(picture-first): <what>`.
- The feature PR: `feat(picture-first): screens keep every function of the one they copy, and are built from its picture`.
