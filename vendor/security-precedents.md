# Vendoring ledger: the security precedents

`skills/security-precedents/SKILL.md`, adapted from Anthropic's **claude-code-security-review**
at commit `0c6a49f` (<https://github.com/anthropics/claude-code-security-review>,
`.claude/commands/security-review.md`, last changed in `c19afa7`), MIT, Copyright (c) 2025 Anthropic.
The upstream has no release tags, so the commit stands in for the version.

The header and row formats are the ones `vendor/methodology.md` defines. This is its own
fragment, and the precedents their own skill rather than a section of the review contract,
because `scripts/build-vendor-ledger.mjs` and `check-provenance` allow one upstream per
fragment and per header (code-review-overhaul A4). The MIT text travels in `THIRD-PARTY-NOTICES.md`.

## Vetting

| Checked | Found |
| --- | --- |
| Licence | `LICENSE` at the root: MIT, Copyright (c) 2025 Anthropic |
| What the repository ships | a GitHub Action (`action.yml`), a Python package (`claudecode/`, including `findings_filter.py`), scripts, tests, docs, examples, and the slash command `.claude/commands/security-review.md` |
| Hooks, `.mcp.json` | none in the command; the command's `allowed-tools` frontmatter grants read-only `git` and file tools, not taken |
| Credentials, network | the Action and `findings_filter.py` call the Anthropic API with an API key (metered, L4); neither is taken. The command itself makes no network call |
| What is taken | prompt text only: the hard exclusions and the precedents |

## What was not taken

| Left behind | Why |
| --- | --- |
| The GitHub Action, `findings_filter.py` and its API call | they need an API key; pilot runs on the subscription (L4) |
| The git-context preamble, the objective, the categories to examine, the methodology phases | the security reviewer's own checklist and the review contract already say what to look for |
| The per-finding filter agents and the confidence threshold of 8 | the review contract's `## Verify` is the one validation step |
| The markdown output format and severity guidelines | the review contract's `## Report` is the one report |
| "Do not use the bash tool or write to any files" | the reviewer may run tests in the worktree it reviews; it already changes no file |

## Pilot's narrowings

Upstream numbers two exclusions 16; the skill numbers them 1 to 18 in upstream order, so
upstream's 16 (documentation) and 17 (audit logs) are the skill's 17 and 18. Thirteen lines keep
a trust boundary of pilot's in scope, each marked *pilot* in the skill and appended to the
upstream sentence, which is left as written:

| Line | Narrowing | Why |
| --- | --- | --- |
| Exclusions 1, 4 and 16, DoS, exhaustion, ReDoS | unbounded time or memory in a hook or guard on tool input stays in scope when its failure lets the guarded call through | a guard that fails open is a bypass, not a DoS |
| Exclusion 11, test files | a real credential in a test or fixture file is still exclusion 2's | a push publishes it wherever it sits |
| Precedent 1, logging URLs | a URL with an embedded credential is a secret | a query token or userinfo is a credential in the log |
| Exclusion 2, secrets on disk | a credential in a tracked file, run record or transcript is never otherwise secured | a push publishes it; the reviewer's hardcoded-secrets row sits outside the precedence exception |
| Exclusion 9, outdated libraries | a dependency the diff adds or upgrades stays in scope | the change itself adds it; the reviewer reads it, with no network (`npm audit` dropped, FUND-F1) |
| Exclusion 12, log spoofing | a log, ledger or run record an agent reads back is agent input | agents read run records and ledgers and act on them |
| Exclusion 14, user content in AI prompts | prompt injection into agent configuration stays a finding, hook output into context and an agent's next tool call included | the slice's prohibited shortcut: no exclusion covers it (S5) |
| Exclusion 15, regex injection | text that becomes a hook matcher, a permission rule, or a pattern gating a tool call, path or permission is agent configuration | a widened matcher bypasses a gate |
| Exclusion 17, insecure documentation | markdown under `agents/`, `skills/`, `rules/`, `commands/`, `hooks/`, `CLAUDE.md`, and any markdown an agent acts on (briefs, slice files, `.claude/`) is agent configuration | pilot's agents and skills are markdown; the exclusion would void the agent-configuration checklist |
| Precedent 3, env vars and CLI flags trusted | hook input, agent-built CLI arguments and environment variables set by repository content are not | a hook reads tool input on stdin; an agent builds CLI arguments from text it read; a cloned repository sets settings `env` and dotenv files |
| Precedent 12, shell command injection | a hook command is not a shell script in this sense | it runs on tool input |

## Vendored files

| File | Upstream | Adapted | What changed and why |
| --- | --- | --- | --- |
| `skills/security-precedents/SKILL.md` | `.claude/commands/security-review.md` | yes | A slash command that runs a review pipeline became a skill the security reviewer preloads beside the review contract. Kept as written: the hard exclusions and the precedents. Added: one paragraph on precedence (this list wins over the reviewer's checklist, except its agent-configuration checklist) and thirteen *pilot* narrowings (see above). Dropped: everything else (A4, L4) |

## Re-syncing

This upstream is not a Claude Code plugin, so `scripts/check-upstream.mjs` cannot find it
and reports it as missing until you clone it and pass
`--root claude-code-security-review=<clone>`. Diff `.claude/commands/security-review.md`
against `c19afa7` and re-apply only changes to the two lists.
