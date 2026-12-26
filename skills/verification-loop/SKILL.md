---
name: verification-loop
description: "A comprehensive verification system for Claude Code sessions. Use when verifying a Claude Code session's work before claiming it is complete."
license: MIT
---

<!-- provenance
upstream: ECC 2.2.0 - skills/verification-loop/SKILL.md
copyright: Copyright (c) 2026 Affaan Mustafa
licence: MIT - see THIRD-PARTY-NOTICES.md
adapted: rewritten as a goal and the checks that prove it, run once on the final state in the phase gate's order; the per-tool command listings, the coverage target, the `/verify` command and the hooks section are dropped
ledger: vendor/toolbox.md
-->

# Verification loop

**The goal:** you say the work is done only after seeing it pass, on the state you are handing over.

Run the project's own commands, each that exists: type check, lint, tests, build. Then:

- Use what you changed the way a person would, and look at what it makes. Green tests do not show that a page renders.
- Read the whole diff for a secret, leftover debugging, a swallowed error and anything you did not mean to change.

Fix what fails and run it again. Report each command with its real result, and say plainly what you could not check.
