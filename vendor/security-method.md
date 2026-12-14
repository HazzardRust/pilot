# Vendoring ledger: the security method

The security reviewer's diff method, `skills/security-diff-method/SKILL.md`, is generated from Cloudflare's
**security-audit-skill** at commit `b76cf16b6b6b9d386f37ca15dbc8b4d292c9a7f6`
(<https://github.com/cloudflare/security-audit-skill>, committed 2026-12-09). It is MIT, Copyright (c) 2025-2026
Cloudflare, Inc. The upstream has no release tags, so the commit stands in for the version. The MIT text
travels in `THIRD-PARTY-NOTICES.md`.

No path names the upstream (L7, ADR 0011). The header and row formats are the ones `vendor/methodology.md`
defines, and this fragment adds one table, `## Pinned files`. Under it `scripts/test/security-method.test.mjs`
checks each adopted file's sha256, as the upstream's host contract asks ("check their hashes",
DIFF-REVIEW.md:163, L4).

## Vetting

At `b76cf16`, from a shallow clone in a scratch directory outside the repository. Upstream code was run only
by path from outside its directory, and only to generate the method text.

| Checked | Found |
| --- | --- |
| Licence | `LICENSE` at the root: MIT, Copyright (c) 2025-2026 Cloudflare, Inc. |
| What the repository ships | `skills/security-audit/`: 20 markdown files, 14 `.cjs` scripts with their tests (Node, no dependencies), `delegate/` (a Python source and `run-agents.cjs`), `deps/`, `diff-review/` with CI examples, `unit-review/`; `bench/` (a Python harness) |
| Hooks, `.mcp.json`, plugin manifest | none. It is installed by copying the skill directory |
| Credentials, environment | none in any file. `delegate/run-agents.cjs:120` reads `XDG_CONFIG_HOME` and `deps/scan-deps.cjs:492` reads `GOPRIVATE`; neither is taken |
| Network | `deps/scan-deps.cjs` alone calls `fetch(` (OSV and package registries); `bench/curate.py` and `bench/history.py` fetch too. No file requires `http`, `https` or `net`. No Cloudflare endpoint, no telemetry. None of these is taken |
| Process starts | `git` through `execFileSync`, no shell, in `diff-review/build-packet.cjs`, `unit-review/plan-units.cjs` and `unit-review/cross-unit.cjs`; `advise.cjs` and `delegate/run-agents.cjs` start other processes and other agent CLIs. No script runs at review time (L2) |
| What is taken | text only: `hostMethod()` of `diff-review/build-packet.cjs` and `reviewerSection()` of `attack-classes.cjs`, generated once at the pinned commit |

## What was not taken

| Left behind | Why |
| --- | --- |
| `build-packet.cjs` and `gate.cjs` at review time, the packet and the gate's JSON report | the host route (DIFF-REVIEW.md:159-173) needs only the method text; a script run per review starts a process and returns a second report format (L2) |
| The method's `## Output` section and `review-schema.json` | the review contract's `## Report` is the one report; the reviewer's field map says where each upstream field goes (A3) |
| `diff-review/verify.md`, the upstream's second check | the review contract's `## Verify` is the one validation step (A3) |
| `companionSection()` and `frameworkSection()` | they need the changed files passed to a builder at review time (L2) |
| `delegate/`, `run-agents.cjs` | they start other agent CLIs; pilot runs on Claude Code subagents on the subscription (L3) |
| `deps/scan-deps.cjs`, `advise.cjs` | the dependency check calls the network; `advise.cjs` loads it (spec 2) |
| `bench/`, the CI examples | a Python harness and pipelines pilot does not run |
| The sweep scripts and their markdown | S2 pins the method tree they need; S1 adopts the diff method only |

## Vendored files

| File | Upstream | Adapted | What changed and why |
| --- | --- | --- | --- |
| `skills/security-diff-method/SKILL.md` | `security-audit-skill b76cf16 - skills/security-audit/diff-review/instructions.md` | yes | Generated, never hand-edited. The body is `hostMethod()` (instructions.md before `## Output`, with `prompt-parts.md` in place), a blank line, then `reviewerSection()` of `attack-classes.cjs`. `{{BUDGET}}` is set to 40 tool calls, the upstream's `BUDGET_MAX`. A skill frontmatter and the provenance header sit above it. The security reviewer preloads it and maps its fields to the contract's report (L2, A3) |

## Pinned files

| Path | sha256 |
| --- | --- |
| `skills/security-diff-method/SKILL.md` | `c7925b7d1e0a425a040abc0eaaf091455fd8a35e253bc8b6a689743746e4337d` |

## Re-syncing

This upstream is not a Claude Code plugin, so `scripts/check-upstream.mjs` cannot find it. To move the pin,
clone the upstream into an empty scratch directory and check out the new commit. Then regenerate the skill
from outside the clone, keeping the frontmatter and the header above the body:

```bash
node -e 'const p=process.argv[1]; const m=require(p+"/diff-review/build-packet.cjs").hostMethod(); const r=require(p+"/attack-classes.cjs").reviewerSection(); process.stdout.write((m+"\n\n"+r).split("{{BUDGET}}").join("40")+"\n")' <clone>/skills/security-audit
```

Then move the commit in the header, in this ledger and in `THIRD-PARTY-NOTICES.md`, and the sha256 above, all
in one reviewed change. `security-method.test.mjs` fails until the pin matches.
