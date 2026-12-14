---
status: proposed
date: 2026-12-13
tags: [review, reviewers, vendoring, code-review-overhaul]
supersedes: []
superseded_by: []
paths: [skills/code-review/SKILL.md, vendor/review.md, agents/typescript-reviewer.md, THIRD-PARTY-NOTICES.md, docs/design/code-review-overhaul/architecture.md]
---
# Slice review follows Anthropic's code-review method through one preloaded contract

We decided that every pilot reviewer preloads one review contract, `skills/code-review`, adapted from Anthropic's
Apache-2.0 code-review plugin: report only high-signal findings, never the six false-positive kinds, quote the rule a
rules finding breaks from a path-scoped `CLAUDE.md` or the root `REVIEW.md` read from the base, judge the slice's
behaviours, and report in one table with pilot's unchanged `Verdict:` line. Today one checklist reviewer looks at a
slice and nothing filters its false findings (issue #255).

## Context

The user asked how Anthropic reviews code, from primary sources, and how pilot differs.

**Sources**

| Source | Taken | Licence | Billing |
| --- | --- | --- | --- |
| `github.com/anthropics/claude-plugins-official/tree/main/plugins/code-review` (`commands/code-review.md`, v1.0.1) | The pipeline: a haiku skip check, a CLAUDE.md finder, 4 parallel finders (2 Sonnet compliance, 2 Opus bug hunters), 1 validator per finding, drop anything not validated. Also the high-signal rule, the six false-positive kinds and citing a quoted rule. | Apache-2.0 | your own session |
| `anthropics/claude-code` `LICENSE.md`, `plugins/code-review` deleted in `aef1f311` | Nothing. The licence reads "All rights reserved", so no text is copied from it. | proprietary | n/a |
| `code.claude.com/docs/en/code-review*.md` (managed Code Review) | The stages Find, Verify, Rank and Post. The severities Important, Nit and Pre-existing. `REVIEW.md`, which is read from the base branch only. | n/a | **usage credits**: rejected |
| `code.claude.com/docs/en/code-review-local.md` (`/code-review`, `/review`) | It honours `CLAUDE.md` and the root `REVIEW.md`. At low effort it reports only its most confident findings. | built in, not on disk | session (subscription) |
| `github.com/anthropics/claude-code-security-review` (`.claude/commands/security-review.md`) | The 17 hard exclusions, the 12 precedents, a filter subtask per finding and a confidence threshold of 8 out of 10. | MIT | the Action needs an API key: Action rejected, prompt text only |
| `claude.com/blog/code-review` | Before, 16% of PRs got substantive comments; now 54% do. Fewer than 1% of findings are marked incorrect. Under 50 lines, 31% of PRs get findings. A review costs $15–25. | n/a | n/a |

**Comparison** (pilot before this ADR; tokens are the median per spawn, Nov–Dec 2026)

| | Anthropic plugin | Pilot before |
| --- | --- | --- |
| When | one PR, on request; skips trivial or already-reviewed PRs | every slice, before integration (`agents/pilot-implementer.md:125`) |
| Reviewers | 4 parallel finders + 1 summariser | 1 language reviewer, + security or database when named (`pilot-implementer.md:125-132`) |
| Models | haiku gates, Sonnet compliance, Opus bugs | Sonnet (`agents/typescript-reviewer.md:5`) |
| Context | diff, PR title and body, path-scoped CLAUDE.md | diff, worktree, slice behaviours, evidence rows (`pilot-implementer.md:135-140`) |
| Rules checked | CLAUDE.md, each violation quoting its rule | a fixed ECC checklist; no CLAUDE.md or rules read |
| What counts | the high-signal rule: certain, not style, not dependent on input | CRITICAL to LOW, including style (`typescript-reviewer.md:107-111`) |
| False-positive filter | 6 named kinds + a validator per finding | none; the implementer judges alone (`pilot-implementer.md:134`) |
| Output | inline comments with full-sha links | table + `Verdict:` (5 agents), none in cpp, go, rust; `Reviewed-by:` trailer (`scripts/trailers.mjs:44`) |
| Whole-change review | none | the fundamentalist, once per feature (`agents/pilot-fundamentalist.md:253`) |
| Tokens | $15–25 a review (managed) | reviewer 5 calls, 95k cache read + 31k write + 3.3k out; implementer 4.5M + 130k + 27k; review is about 3% of a slice |

## Decision

- **L1** One contract, `skills/code-review`, preloaded through `skills:` frontmatter, never pasted into each reviewer.
- **L2** It is adapted from the claude-plugins-official command (Apache-2.0) with its own ledger fragment,
  `vendor/review.md`, and the full licence text in `THIRD-PARTY-NOTICES.md`. Nothing is copied from
  `anthropics/claude-code`, whose licence is proprietary.
- **L3** The verdict words (BLOCK, WARN, APPROVE) and `Reviewed-by:` stay, because `scripts/trailers.mjs` and
  `scripts/fix-proof.mjs` parse them. Pre-existing is a severity that never counts toward the verdict.
- **L4** Everything runs as Claude Code subagents on the subscription: no managed Code Review, no API-key Action.
- **L5** Rules are the `CLAUDE.md` files on each changed file's path plus the root `REVIEW.md`, read from the base.

## Alternatives rejected

- Managed Code Review (usage credits) and the security-review Action (an API key).
- Anthropic's Important, Nit and Pre-existing as verdicts: two parsers read pilot's words.
- Keeping the mattpocock two-axis process and the Fowler smell baseline: Anthropic excludes general code quality, and
  the fundamentalist owns principles on the whole feature.

## Consequences

The Opus bug finder was first built per slice (S4); the user's pivot (ticket thread, 2026-12-13) moved it to one sweep per feature at step 7, beside the principles review, with its validators on its CRITICAL and HIGH rows (S15). Its `Review:` rows ride QA's feature-review commit (A10), and the validators on a slice reviewer's rows stay per slice (A9).

A reviewer spawn costs the contract's tokens on top of its checklist (measured per slice with
`node scripts/measure-prompt.mjs`). The before table on a frozen diff is in
`docs/design/code-review-overhaul/evidence/before.md`, so the after-run can be judged against it.
