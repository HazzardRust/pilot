# Brief: deck-in-memory

The facts every implementer of this feature shares. Read this first, then your slice file.

## Repository

`C:/Users/jrylk/Projects/pilot` (GitHub `HazzardRust/pilot`). Never work in that checkout or in another session's worktree.
Create your own beside it, named `pilot-deck-in-memory-s<n>`, and run `npm ci` in it before the first test run.

## Base and PR target

The base is `feat/deck-in-memory`. No slice starts until deck-never-blocks has landed on `hazzardrust-pilot` and that is merged into the base. The feature PR targets `hazzardrust-pilot`. A slice is a pushed branch
`slice/deck-in-memory-s<n>`, integrated by the co-pilot; never a PR.

## Remote

Remote: origin

## Gate command

- `npm test` (runs `node scripts/gate.mjs`).
- The run's ledger: `pilot test --since origin/hazzardrust-pilot`.
- Full runs only through `pilot test`, never plain `node --test` over a directory. A few named files are fine.

## Known flaky

- `act_deck::alerts_land`.
- `deck/test/lander-idle.test.mjs:357` under load.
- `deck/test/daemon-rss.test.mjs` on this machine until deck-never-blocks lands (96.7 MB against 96).

## Live checks

- Scratch decks only (`pilot deck --scratch`), on their own store or a copy. Never the deck at 4321, never `~/.claude/pilot/deck.json` itself.
- Never run `pilot deck --help`.

## File limit

800 lines. `deck/server-routes.mjs`, `deck/items.mjs`, `deck/server-tools.mjs`, `deck/store-items.mjs` and `deck/store-core.mjs` are near it: new code goes in new files.

## Commit trailer

```
Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>
```

## PR footer

```
🤖 Generated with [Claude Code](https://claude.com/claude-code)
```

## Live root

C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles

- A slice: `feat(deck-in-memory): S<n> <title>`, the title lower-case first.
- A fix round: `fix(deck-in-memory): <what>`.
- The feature PR: `feat(deck-in-memory): deck in memory, saves only what changed`.
