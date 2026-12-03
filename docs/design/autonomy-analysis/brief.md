# Brief: autonomy-analysis

The facts every implementer of this feature shares. Read this first, then your slice file.

## Repository

`C:/Users/jrylk/Projects/pilot` (GitHub `HazzardRust/pilot`). Default branch `main`, pilot branch `hazzardrust-pilot`.
Never work in that shared checkout or in another session's worktree. Create your own beside it,
`pilot-autonomy-analysis-s<n>`.

## Remote

Remote: origin

## Base and PR target

The base is `feat/autonomy-analysis`, cut from `design/autonomy-analysis`, itself on `origin/hazzardrust-pilot`
(21821b4d). A slice is a pushed branch `slice/autonomy-analysis-s<n>`, integrated by the co-pilot into
`feat/autonomy-analysis`; the feature PR targets `hazzardrust-pilot`. S2 has no branch: the pilot runs it (L3).

## PR titles

- A slice: `feat(autonomy-analysis): S<n> <title as in the artefact, lower-case first>`
- A fix round: `fix(autonomy-analysis): <what>`
- The feature PR: `feat(autonomy-analysis): what stops unattended runs, and what would remove each stop`

## Commit trailer

Every commit ends with these two lines, copied exactly:

```
Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01NXgSFruvq9XekXYorRZrAj
```

## PR footer

Every PR body ends with these lines, copied exactly:

```
🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01NXgSFruvq9XekXYorRZrAj
```

## Live root

C:\Users\jrylk\.claude\pilot\live untrusted

## Artefact

`docs/design/autonomy-analysis/architecture.md`, slices in `slices/S<n>.md`, raw measures in `notes.md`. Terms (§4)
are fixed; locked decisions §5 are not moved by a slice. No ADR (L6).

## Records

The census reads `~/.claude/pilot` (`classifier.log`, `deck.json`, `handoff-trace.jsonl`) and
`docs/design/*/run.json`, read-only, through a copy in a temp dir. Nothing writes the home store. No
`command` text, item body or transcript line is committed (L5).

## Gate command

```
npm ci
npm test
```

`npm test` runs `node scripts/gate.mjs`. S1 changes one Markdown file; the gate still runs once on the final state.

## Known flaky tests

- `deck/test/view-pool-failure.test.mjs:53` "a hung worker is cut off at the timeout" (fails when two full gates run at once).
- `findCredential`'s 50 ms bar.
- Rust `act_thread::a_refusal_comes_back_with_its_reason` (failed once, passed on rerun).
- `pilot checks` reports a cancelled duplicate CI run as red.

## Diff limit

150 changed lines per slice. Past that, stop and ask `main`.
