---
name: security-sweep
description: One security sweep of a whole repository on request, by Cloudflare's unit review on the pinned method tree - plan, one read-only Opus reviewer per unit, merge, second check, cross-unit pass, one FINAL-REPORT.md outside the repository. Use when the user asks for a security sweep or runs /pilot:security-sweep [<repo>] [--scope <dir>]. Never per run; not for one diff (the security reviewer).
---
<!-- provenance
upstream: security-audit-skill b76cf16 - skills/security-audit/UNIT-REVIEW.md
copyright: Copyright (c) 2025-2026 Cloudflare, Inc.
licence: MIT - see THIRD-PARTY-NOTICES.md
adapted: the section "In an agent session" and the steps it drives, rewritten for Claude Code subagents on the subscription (L3): the advise step dropped (advise.cjs loads the dependency check, which calls the network, A6); the plan and the user's yes stay in the session, and the driving goes to one `pilot:security-sweeper` with `pilot:sweep-reviewer` children, at most 8 at once (A4); the output goes to a directory outside the repository and the session gets its path and counts, no deck item and no tickets (A5); the dependency check, its passes and round 2 are gaps, never run (A6); Opus for every agent (L10) (cloudflare-security-audit S3)
ledger: vendor/security-method.md
-->

# Security sweep

A **security sweep** reads a whole repository for security defects, as a set of
small reviews: a script divides the files into units, one read-only reviewer
reads each unit, scripts merge the replies, a checker checks each finding, and
a cross-unit pass follows what one unit cannot see. It runs only when the user
asks, never as part of a run, and it changes nothing in the repository.

The session that runs this skill plans the sweep and asks the user. One
`pilot:security-sweeper` drives the rest, so the replies never pass through
this session's context.

## Before

1. **Not beside a run.** When the deck shows a piloted run live in any
   repository, say so and stop: a sweep holds 8 reviewers and its driver,
   which only fits the thirteen-agent ceiling alone.
2. **The repository.** `<repo>` from the request, else
   `git rev-parse --show-toplevel` from the session's directory. It must be a
   git checkout (the planner lists files with `git ls-files`): when it is not,
   say so and stop. Each `--scope` is a path inside it that exists and
   matches `^[A-Za-z0-9._][A-Za-z0-9._/-]*$`, with no `..`; refuse any other,
   since a repository names its own files. A `--base`, `--head` or commit the
   user names must match `^[A-Za-z0-9][A-Za-z0-9._/-]*$`; refuse any other.
   Every value is passed double-quoted.
3. **An untrusted clone runs in a sandbox.** The planner reads a threat-model
   file through symlinks and every reviewer reads every file. A repository
   you do not trust is swept inside a sandbox or a throwaway machine, never on
   the user's own: say so, and stop unless the user confirms it is one.
4. **The directories.** `SKILL_DIR` is
   `${CLAUDE_PLUGIN_ROOT}/skills/security-sweep/method`, the pinned tree of
   the installed plugin, never a copy inside the repository under review.
   `OUT` is a new directory `<scratchpad>/security-sweep-<repo name>-<yyyymmdd-hhmm>/`,
   outside the repository, so no later sweep reads this one's report as code.

## Plan, and ask

Run, as one command, with each `--scope` the user gave:

```bash
node "$SKILL_DIR/unit-review/plan-units.cjs" --repo "$REPO" --out "$OUT/plan" [--scope "<dir>"]...
```

Its printed line (units, files, packets) is all you need: do not read a
packet or `plan.json`. Exit 10: nothing to review; say so and stop. Exit 2:
give the user its last line and stop.

Then ask the user, with the numbers: one Opus reviewer per packet, in groups
of at most 8; one checker per 10 findings; one cross-unit agent per about 40
items; the later passes, an agent or a few each. The upstream measured 50 to
65 agents and 1 to 1.5 hours for 50,000 to 80,000 lines. Start nothing
without their yes; without it, stop and leave `OUT` as it is.

## Sweep

Spawn one `pilot:security-sweeper` in the background. Its brief: `REPO`,
`SKILL_DIR` and `OUT` as absolute paths, each `--scope`, the packet count the
user agreed to, and any `--base`, `--head` or commit the user named (none
when they named none). Wait for its return; do not drive it.

## Report

Give the user what the sweeper returned: the `FINAL-REPORT.md` path, the
findings and gaps counts, the agents started and the duration, and the steps
not run. Always say that no dependency was checked: the dependency check
calls the network and does not ship with this plugin, so it is a gap of every
sweep. A `scan-deps` command printed in the report or by a script is not for
the user to run: it is not installed.

Nothing goes to the deck and no ticket is posted: the user reads the report
and decides.
