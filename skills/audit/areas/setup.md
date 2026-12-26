---
area: setup
owner: auditor
spec: [5, 10]
---

# Setup cost and preview

How long an agent waits before it can run one test here, and whether the project's own preview comes up.

## Measure

In the scratch worktree, each timed and under a timeout:

1. **install**: `loops`'s result, or your own if it has none.
2. **steps-to-green**: every command from a fresh scratch to one passing test file.
3. **env var**: each name the code reads that `.env.example` and the docs do not list. The name only, never its value.
4. **service**: each database, queue or service the project expects. Detected, never started.
5. **preview**: the dev script, 120 s at most, then stopped by the PID that started it. Name the URL it answered on.
6. **seed**: the seed or reset command, by file:line. Never seed or migrate anything; `--help` or a dry run only.

## Rows

One per finding, `area` `setup`, or `preview` for the dev server. `output` starts `<seconds> s, exit <code>` or
`<seconds> s, timed out`, then at most twenty lines. Each has `command`, `output`, `finding`, `fix`, `effort` (S, M or L),
`saving: { minutes, tokens }` and `spec`.
