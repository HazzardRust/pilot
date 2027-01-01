# Vendoring ledger: the review contract

`skills/code-review/SKILL.md`, adapted from Anthropic's **code-review** plugin 1.0.1 in the
claude-plugins-official marketplace (<https://github.com/anthropics/claude-plugins-official>,
`plugins/code-review/commands/code-review.md`), Apache-2.0. Its `LICENSE` names no copyright
holder (the appendix template is unfilled) and the plugin ships no `NOTICE` file; its
`.claude-plugin/plugin.json` names Anthropic as author.

The header and row formats are the ones `vendor/methodology.md` defines. This is its own
fragment because `scripts/build-vendor-ledger.mjs` refuses a fragment that mixes upstreams,
and the contract replaced a mattpocock-skills file (code-review-overhaul L2). The Apache-2.0
text travels in full in `THIRD-PARTY-NOTICES.md`; the header's `adapted:` line is the
notice, required by its section 4(b), that this project changed the file.

## Vetting

| Checked | Found |
| --- | --- |
| Licence | `plugins/code-review/LICENSE`: Apache License 2.0, 202 lines, no copyright line, no `NOTICE` file |
| What the plugin ships | `.claude-plugin/plugin.json`, `LICENSE`, `README.md`, `commands/code-review.md` |
| Hooks, `.mcp.json` | none |
| Credentials | none; nothing names an API key or a GitHub workflow, so it runs on the Claude subscription (spec 5) |
| Network | none of its own; its prompt says "Do not use web fetch". It calls `gh` and an inline-comment MCP tool, neither taken |
| Not this source | `anthropics/claude-code`'s deleted `plugins/code-review` is "All rights reserved", so no text came from it |

## What was not taken

| Left behind | Why |
| --- | --- |
| The haiku skip check (closed, draft, trivial, already reviewed) | pilot reviews every slice, never skipped as trivial (code-review-overhaul §3 Overhaul, keep) |
| The CLAUDE.md-finder and PR-summary agents, and the four parallel finders | one preloaded reviewer per slice reads the rules itself; the bug finder is a later slice's own agent |
| `gh pr comment`, `mcp__github_inline_comment__create_inline_comment`, `--comment` and the full-sha link format | pilot reports one table to the implementer, never to a PR (out of scope) |
| The `allowed-tools` frontmatter | a reviewer's tools are its own agent definition's |
| "Create a todo list", "all tools are functional" | orchestration notes for the upstream's pipeline, not the review's reasoning |

## Vendored files

| File | Upstream | Adapted | What changed and why |
| --- | --- | --- | --- |
| `skills/code-review/SKILL.md` | `commands/code-review.md` | yes | A slash command that runs a PR pipeline became the contract one reviewer preloads. Kept: the high-signal rule, the six false-positive kinds, quoting the exact rule broken with only path-scoped `CLAUDE.md` files applying, and one validator's job (confirm with high confidence or drop), which becomes `## Verify`. Changed: rules are also the root `REVIEW.md`, read from the base (L5); the Spec section judges the slice file's behaviours; pre-existing issues may be listed as `PRE-EXISTING` rows that never count; the output is pilot's table and `Verdict:` line, whose words stay (L3); any item the reviewer's own checklist names is a rule, so a reachable path to it is a finding though it depends on input or state (S9, S12); a brief may name language rules folders, whose musts are rules, and the report then says `Rules read:` (any-language-review S1). The mattpocock two-axis process and the Fowler smell baseline it replaced are gone (A3). |

## Re-syncing

Upstream is installed at `~/.claude/plugins/marketplaces/claude-plugins-official/plugins/code-review`
(or the version cache `~/.claude/plugins/cache/claude-plugins-official/code-review/<version>`). Diff
`commands/code-review.md` against 1.0.1 and re-apply only changes to the reasoning in the
kept parts; the pipeline and the output shape are this project's.
