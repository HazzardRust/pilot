---
status: proposed
date: 2026-12-26
tags: [tests, methodology, skills, crew]
supersedes: []
superseded_by: []
paths: [skills/test-design/SKILL.md, skills/code-review/SKILL.md, rules/vertical-execution.md, agents/pilot-implementer.md, agents/pilot-fundamentalist.md]
---
# A test is written where a break costs, not before every change

We decided:

- A test is written where a break would be costly and easy to miss: parsing, saved data, money, permissions, merging and landing, or a rule with many cases. Elsewhere the thing is run and looked at. The standard lives in `test-design`, and the architect marks a behaviour `test` by it.
- Nobody has to write the test before the code. The `tdd-workflow` skill is gone.
- A bug fix still shows a test that fails without the fix.
- A coverage percentage is no reason for a test, and this outranks a target in a language's rules.
- No test checks what a document says, a heading or an absent word included. This replaces the structural lint that ADR 0180 (L5, L6) allowed. A change that breaks such a test deletes it.

This replaces the red-then-green rule for deterministic logic in ADR 0185 (L4), and the split between `test-design` and `tdd-workflow` in ADR 0180 (L2).

## Context

The repository holds about 139,600 lines of tests for 68,800 lines of code. Tests of prose kept arriving after ADR 0180 banned them. The user asked for fewer of both.

## Consequences

- A test that never failed may check nothing, and more regressions may reach QA. The proof kept for bug fixes, the reviewers and QA are what is left to catch them.
- A document can lose a heading or a rule with the suite green. The reviewer reads for it.
- The existing tests of documents went in the same change: 65 files, and single tests in others. What stayed checks what a program reads or resolves: an agent's tools, model and skills, a link, file or command a document names, a version, a ledger, a size limit, a list or limit shared with code. `scripts/shell-rules.mjs` stayed too: it holds two safety sentences every agent with a shell carries.
