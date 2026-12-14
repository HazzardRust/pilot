---
status: proposed
date: 2026-12-14
tags: [review, security, vendoring, cloudflare-security-audit]
supersedes: [0103]
superseded_by: []
paths: [agents/security-reviewer.md, skills/security-diff-method/SKILL.md, vendor/security-method.md, THIRD-PARTY-NOTICES.md, docs/design/cloudflare-security-audit/architecture.md]
---
# Security review follows Cloudflare's diff method, once per feature, from a hash-pinned copy

We decided that pilot's security reviewer reviews a diff by the method of Cloudflare's MIT-licensed
`security-audit-skill`, pinned at commit `b76cf16`. It takes the method's documented host route: method text only,
generated once, preloaded, and hash-checked. The review runs once per ticket on the whole feature diff, not per
slice, and it runs on Opus. Today the reviewer is a generic checklist adapted from ECC. It was never measured, and it
runs on most slices of a feature.

## Context

The user asked for `github.com/cloudflare/security-audit-skill` in pilot. It ships a diff review and a codebase-wide
unit review. The diff review documents a route for a host that already has its own reviewers and report format
(DIFF-REVIEW.md:159-173). The host vendors the method text, checks its hashes, fills the tool budget, and maps the
method's fields to its own report. Critical findings block, and so do high findings at confidence medium or more.

Before and after on a planted defect and its benign twin (`docs/design/cloudflare-security-audit/evidence/`): today's
reviewer found the planted arbitrary file read at the right line in 2 of 2 runs. It reported HIGH with `Verdict: WARN`,
so the hold would not stop it.

## Decision

- **L2** The diff review takes the host route: `skills/security-diff-method/SKILL.md` is `hostMethod()` plus
  `reviewerSection()` at the pinned commit, with the budget set to 40. No packet builder and no gate run at review time.
- **L3** Everything runs as Claude Code subagents on the subscription. The upstream's delegate runner and every
  API-key path are left out.
- **L4** The adopted text is pinned by sha256 in `vendor/security-method.md` under `## Pinned files`.
  `scripts/test/security-method.test.mjs` fails on one changed byte. The pin moves only in a reviewed change.
- **L7** No path names the upstream: `skills/security-diff-method/`, `skills/security-sweep/`, `vendor/security-method.md`.
- **L9** Security review runs once per ticket, on the whole feature diff, beside the principles review. The per-slice
  spawn and its integrate hold go, so this ADR supersedes ADR 0103. The per-slice language reviewers and their
  security checklist items stay.
- **L10** The per-ticket security review and the sweep's reviewers run on Opus.
- **L11** The sweep's four scripts and the six helpers they load ship unchanged and pinned. They carry no per-file
  provenance header, because a header would change bytes the scripts hash and embed. Provenance lives in the
  ledger's `## Pinned files`. This narrows ADR 0011's rule that every copied file carries a header, for byte-pinned
  upstream files only.
- **L12** A short-path ticket gets the same per-ticket review, spawned by the pilot before its gate2.
- The review contract's `## Report` and `## Verify` stay the one report and the one check (A3). The reviewer's
  `## Field map` maps the upstream's severities 1:1 to CRITICAL-LOW and puts attacker, path and missing control in the
  `Finding` cell. Blocking means critical, or high at confidence medium or more, and that is the reviewer's approval
  criteria. The precedents' exclusions still beat the method's "What counts".

## Alternatives rejected

- Running `build-packet.cjs` and `gate.cjs` per review: it starts a process each time and returns a second report format.
- The upstream's delegate runner: it starts other agent CLIs.
- Re-syncing unpinned through `check-upstream.mjs`: that reads an installed copy this machine does not have.
- Keeping the per-slice security review beside the per-ticket one: the user ruled that slices already get enough review.
- Sonnet for the security review: cheaper per spawn, but the upstream asks for its strongest model.

## Consequences

- A slice that touches hooks, shell, auth or input now merges before any dedicated security look. Its findings arrive
  after later slices have built on it.
- Each security spawn costs more of the subscription (Opus).
- Moving the upstream commit is one reviewed change: regenerate the skill, move the sha256, the header, the ledger and
  the notices together. The test fails until they agree.
- The reviewer's generic checklist (OWASP list, code pattern table, and the rest) is gone. Its agent-configuration
  checklist, shell rules and prompt-defence baseline stay, because they hold pilot's own trust boundary.
