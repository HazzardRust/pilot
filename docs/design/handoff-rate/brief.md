# handoff-rate: implementer brief

## Repository

`C:/Users/jrylk/Projects/pilot` (GitHub `HazzardRust/pilot`). Never edit in the shared checkout.

## Base

`feat/handoff-rate`, cut from `hazzardrust-pilot`. The record's run base is `hazzardrust-pilot`; `pilot base` names feat/handoff-trace, which is parked red, and main overrode it (A1). Never write the bare name `pilot` as the base: origin/pilot is a stale, unrelated branch.

## PR target

`hazzardrust-pilot` (the feature PR; the deck opens it as a draft at gate1). Slices integrate into `feat/handoff-rate` as one commit each, never as a PR.

## Remote

Remote: origin

## Gate command

`pilot test --since origin/hazzardrust-pilot`. A fresh worktree needs `npm ci` first. Rune slices also run `cargo test --manifest-path deck/rune/Cargo.toml`.

Repo lint: no `*.mjs` or `*.js` file may contain 4399 as a substring, numeric literals included (`deck/test/free-port.test.mjs`).

## Known flaky tests

- `evidence-mutation` (`the cap holds`, 60 s timeout): times out in the full gate and passes alone.
- Rust `queue::a_failed_post_comes_back_through_settle` on windows-latest.
- The `deck_post gate2` test: fails alone under bare `node --test` and passes under `pilot test`.

## Commit trailer

```
Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFqquige3AMug6Bhovd
```

## PR footer

```
🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFqquige3AMug6Bhovd
```

## Live root

C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles

- Slice: `feat(handoff-rate): S<n> <title>`, the title starting lower-case, e.g. `feat(handoff-rate): S1 pilot hand-offs per day on a Rune panel`.
- Fix round: `fix(handoff-rate): <what>`.
- Feature PR: `feat(handoff-rate): the deck shows how often hand-offs happen`.

## Shared facts

- Every test runs on a scratch deck (`PILOT_DECK_DIR` temp, its own port) and a scratch `HOME`. Never use the user's deck at 4321 or the real `~/.claude`.
- The panel shows counts, ids, times and token figures only (L2): no session id, root path, title or body.
- `deck/trace.mjs` is not touched (L5). feat/handoff-trace rewrites it.
- Owned files stay disjoint from feat/stuck-stash: `deck/ui`, `deck/store-items.mjs`, `deck/server-wait.mjs` and `deck/stash.mjs` belong to it.
