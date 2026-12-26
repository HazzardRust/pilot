---
area: loops
owner: auditor
spec: [6, 11]
---

# Feedback loops

How long an agent waits to learn whether a change worked, and whether the answer can be trusted.

## Measure

In the scratch worktree, each timed and under a timeout:

1. The install the lockfile implies, under 600 s. `setup` reuses this result.
2. The full suite twice, under 900 s each: a test that differs is a flake.
3. One test file alone, under 180 s.
4. The typecheck and the lint, under 300 s each.

## Rows

A slow suite, a flake (naming each test and both results), a step that fails or times out, and any of these the project
does not have. `output` starts `<seconds> s, exit <code>` or `<seconds> s, timed out`, then at most twenty lines.
