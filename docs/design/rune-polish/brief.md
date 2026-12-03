# rune-polish: implementer brief

## Repository

C:\Users\jrylk\Projects\pilot (the shared checkout is on an old `main`; never work in it).

## Base

`feat/rune-polish`, cut from `feat/api-design-skill` (b2beb5d6, concluding itm_11868dab18f7). Slice branches are cut from `feat/rune-polish` and integrated into it; the feature PR targets `feat/api-design-skill` until that lands, then the pilot branch.

## Remote

Remote: origin

## Gate

`npm test` (runs `scripts/gate.mjs`), then for a Rust slice `cargo test --manifest-path deck/rune/Cargo.toml` and `cargo clippy --manifest-path deck/rune/Cargo.toml --all-targets -- -D warnings`.

Run every cargo build at low priority: a Rune release build takes about 8 minutes, maxes the CPU and starves the live deck. On Windows, `start /LOW /B /WAIT cargo …` from cmd, or in PowerShell `$p = Start-Process cargo -ArgumentList … -PassThru -NoNewWindow; $p.PriorityClass = 'Idle'; $p.WaitForExit()`. Prefer debug builds for looks; one release build for QA only.

## Known flaky tests

- ubuntu "a 6 s deck still says why" (5002.8 ms, seen twice, green on re-run).

## Deck daemon

It stalls 1.4-4.7 s in bursts today. Retry a timed-out deck call once, then tell `main`.

## Commit trailer

Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFruvq9XekXYorRZrAj

## PR footer

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFruvq9XekXYorRZrAj

## Live root

C:\Users\jrylk\.claude\pilot\live untrusted

## PR titles

- Slice: `feat(rune-polish): S<n> <title>`, the title lower-case first.
- Fix round: `fix(rune-polish): <what>`.
- Feature PR: `feat(rune-polish): Rune polish`.

## Human step

The installed 0.9.13 will not refresh at the same version, so the user sees the new Rune from QA's build of the feature tip, or after the release PR with the pin is merged and the plugin reinstalled.

## Looking at Rune headless

`<target>/pilot-deck.exe --open "screen=thread&id=<itm>" --snap out.png` renders one frame against the live daemon (GET only). The shared Rune target is `%LOCALAPPDATA%\pilot\rune-target`.
