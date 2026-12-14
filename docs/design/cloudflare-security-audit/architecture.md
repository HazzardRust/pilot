# cloudflare-security-audit: Cloudflare's security method in the review and as an on-request sweep

Ticket `itm_8f357ba59816` · base `hazzardrust-pilot` (12da6d06; the build is cut after code-review-overhaul lands) · ADR NNNN

## Overview

- **What changes**: the security check on each change now follows Cloudflare's published method. A new
  command sweeps a whole repository for security defects on request.
- **Why**: today's security check is a generic checklist. It was never measured, and nothing can look at a
  whole codebase at once.
- **What you'll notice**: security findings name the attacker, the path and the missing control. A sweep
  takes a repository and hands back one report.
- **Can it be undone**: two-way door. Prompt files, two helper roles and a pinned copy of Cloudflare's
  scripts are added; no data moves. Security checks and sweeps use more of the subscription.

## 1. Problem

The user wants `github.com/cloudflare/security-audit-skill` brought into pilot. It has a diff security review,
and the rest of the skill set is aimed at full codebase sweeps. Today pilot's security review is one agent,
`agents/security-reviewer.md`, adapted from ECC 2.2.0. It runs per slice, and only when a slice hits the
security trigger.

## 2. Spec

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | The upstream is vetted at a pinned commit before anything is adopted. | `vendor/security-method.md` vetting table covers ships, hooks, credentials, network, process starts and licence, at commit `b76cf16`; `THIRD-PARTY-NOTICES.md` has 1 new MIT row with the full text; `node scripts/build-vendor-ledger.mjs --check` exits 0. |
| 2 | *assumed (A1)*: nothing adopted calls the network, carries a credential or adds a hook. | 0 new entries in `hooks/hooks.json`. In the shipped upstream files: 0 hits for `fetch(`, `require("http")`, `require("https")` or `require("net")`, and 1 URL literal (gate.cjs's SARIF `$schema`), listed as data. `scan-deps.cjs`, `advise.cjs`, `run-agents.cjs`, `delegate/`, `bench/` and the CI examples: 0 files shipped. |
| 3 | Today's security reviewer is compared with the upstream piece by piece, each with adopt, keep or delete. | §3 Comparison: every section of `agents/security-reviewer.md` on `feat/code-review-overhaul@dbd4368` has a row anchored file:line (17 rows), signed at Gate 1. |
| 4 | The security reviewer reviews a diff by the upstream's method. practitioner: AppSec eval lead (precision on a benign change counts as much as recall). | Before/after on 2 frozen diffs, a planted defect and its benign twin, 2 runs per arm per diff (8 spawns). Bar: after flags the planted defect at its file:line, blocking, in 2 of 2 runs, and after's false positives on the benign twin are no more than before's. |
| 5 | *assumed (A1)*: `/pilot:security-sweep` runs the upstream unit review on a repository on request. | Run on `fixtures/security-sweep/` (1 planted defect). Bar: `FINAL-REPORT.md` names the defect at its file:line; the report lists every step as run or as a gap; 0 network calls (the dependency check is never run). |
| 6 | Built after code-review-overhaul lands. | `git merge-base --is-ancestor <overhaul merge sha> feat/cloudflare-security-audit` exits 0. |
| 7 | The adopted upstream text cannot drift unseen. practitioner: upstream's host contract (DIFF-REVIEW.md:163, "check their hashes"). | `scripts/test/security-method.test.mjs` fails when 1 byte of a pinned file changes (shown red, then green); the diff method's text equals `hostMethod()` + `reviewerSection()` of the pinned tree. |
| 8 | The security trigger and the per-slice security hold are unchanged. | `scripts/test/integrate-slice-commit.test.mjs` and `check-slices.test.mjs` pass with 0 changed lines; 0 lines of ADR 0103 or `scripts/trailers.mjs` change. |

Agreed with `main` as the working spec, subject to A1 and A2; 7 and 8 are implied lines main accepted.
Grilling depth: forks (`itm_3d7a2b430181`).
Cannot mean here: upstream's CI gate and SARIF/Code Quality uploads, the six-phase audit (sandbox, 120-150
agents), the threat-model writer mode, the dependency check.

## 3. Findings

**Upstream** (`b76cf16`, 2026-12-09, MIT (c) 2025-2026 Cloudflare; shallow clone, read, nothing run)

| Checked | Found |
| --- | --- |
| Ships | `skills/security-audit/`: 20 .md (~400KB), 14 .cjs + tests (~600KB, Node, no deps), `delegate/*.py`, CI examples; `bench/` (Python harness, ~400 labelled cases) |
| Hooks, `.mcp.json`, manifest | none; installed by `cp -rL` into a skills directory |
| Credentials, env | none; `run-agents.cjs` reads `XDG_CONFIG_HOME`, `scan-deps.cjs` reads `GOPRIVATE` |
| Network | `deps/scan-deps.cjs` only: OSV and 11 package registries (`fetch` at :558-746). No Cloudflare endpoint, no telemetry |
| Process starts | `git` through `execFileSync`, no shell: plan-units.cjs:142-497, cross-unit.cjs:269, build-packet.cjs:155. `run-agents.cjs` starts other agent CLIs |
| Require graph | the 4 sweep scripts load attack-classes, framework-defaults, org-context, gate, build-packet, deps/parsers; `advise.cjs` loads `scan-deps.cjs` |
| Diff review, host route | DIFF-REVIEW.md:159-173: a host reviewer takes `hostMethod()` (instructions.md before `## Output`, parts filled) and `reviewerSection()`, maps fields to its report; critical, and high at confidence >= medium, block |
| Sweep | UNIT-REVIEW.md:13-40, 92-132: plan, one read-only reviewer per ~12-file unit, merge, second check, cross-unit, final report. :96 forbids the driver writing its own planner or merge. 50-65 agents, 1-1.5 h for 50-80k lines |

**Pilot today** (`feat/code-review-overhaul@dbd4368`, unlanded): `agents/security-reviewer.md` (143 lines,
Sonnet, preloads `pilot:code-review` and `pilot:security-precedents`). It is spawned when a slice's `Reviewers:`
line names it (`agents/pilot-implementer.md:132`). The hold is `assertSecurityVerdict` in `scripts/trailers.mjs`, pinned by
`integrate-slice-commit.test.mjs:127-140`. 536 of 968 slice files in this repo name it. The vendoring
pattern is `vendor/security-precedents.md`, with provenance headers checked by `scripts/check-provenance.mjs`
(markdown `<!-- provenance -->` only). No executable file has ever been vendored (`vendor/toolbox.md:34`).
`scripts/vocabulary.mjs:57-64` retires a word that 29 upstream lines use.

**Comparison** (spec 3; pilot column is `agents/security-reviewer.md` at dbd4368)

| Piece | Pilot | Upstream | Verdict |
| --- | --- | --- | --- |
| Model | `:5` sonnet | strongest model, high effort | adopt Opus (A2) |
| Preloads | `:6` code-review, security-precedents | – | keep, add `pilot:security-diff-method` |
| Prompt Defense Baseline | `:17-24` | – | keep |
| Shell rules | `:26-29` | – | keep |
| Role line | `:31-33` | instructions.md rules | delete, upstream's |
| Core Responsibilities | `:35-42` | "What counts" | delete, upstream's |
| `npm audit` on a manifest change | `:44-50` | dependency check (network) | keep, upstream's not taken |
| Initial scan | `:54-56` | "Method" | delete, upstream's |
| OWASP Top 10 list | `:58-68` | attack-class reviewer section | delete, upstream's |
| Code pattern table | `:70-83` | attack-class reviewer section | delete, upstream's |
| Agent configuration checklist | `:85-99` | agent-steering files reviewed, no checklist | keep (pilot's trust boundary) |
| Key Principles | `:101-107` | – | delete |
| Common False Positives | `:109-116` | "What counts" + precedents | delete |
| Emergency Response | `:118-125` | – | delete; the hold blocks |
| When to Run | `:127-131` | – | delete; the trigger is in `vertical-slicing` |
| Success Metrics, Remember | `:133-143` | – | delete |
| Report format | contract `## Report` | JSON `## Output` | keep the contract; field map (A3) |
| Second check | contract `## Verify` | `verify.md` | keep the contract's |
| Known findings, companion and framework sections | – | need the builder at review time | not taken |

**Seams** (deepening pass)

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Security reviewer | `pilot:security-reviewer` spawned on a diff → contract `## Report` rows + `Reviewed-by` verdict | the diff method, precedents, contract, agent-config checklist, field map | in-process |
| Diff method | `skills/security-diff-method/SKILL.md`, preloaded; equals `hostMethod()` + `reviewerSection()` | upstream rules, method, severity, attack classes | in-process |
| Pinned method tree | `plan-units.cjs`, `merge-units.cjs`, `cross-unit.cjs`, `final-report.cjs` CLIs: `--repo`, `--out`, exit codes, `next:` line | unit planning, merge, dedupe, report | local-substitutable (git, fs) |
| Sweep driver | `/pilot:security-sweep [<repo>] [--scope <dir>]` → `FINAL-REPORT.md` path + counts | plan, spawn in groups, save replies, merge, passes | in-process over the tree |
| Pin ledger | `vendor/security-method.md` `## Pinned files` (path, sha256) checked by `security-method.test.mjs` | drift of the tree and of the method's text | local-substitutable |

Deletion test: the driver agent survives (without it, 50+ replies pass through the main session's context
twice, UNIT-REVIEW.md:130). So does the sweep reviewer agent (upstream: an agent type with its own output
schema breaks the merge, UNIT-REVIEW.md:38). No shallow module needs a fold, so there is no fold slice.

## 4. Ubiquitous language

- **Security sweep**: the on-request, codebase-wide security pass over one repository, run on the upstream's unit review. Never per run. Goes to `GLOSSARY.md` (S3). _Avoid_: security audit (collides with **Audit**), full audit, unit review. Clash: code-review-overhaul's pivot calls the bug finder's pass a "whole-feature sweep" (not yet on its pushed branch). That pass keeps "whole-feature"; this term keeps "security".
- **Diff method**: the upstream's host text, `hostMethod()` + `reviewerSection()`, preloaded by the security reviewer.
- **Pinned method tree**: the verbatim upstream subset at `b76cf16` under `skills/security-sweep/method/`, hash-checked.
- **Sweep reviewer**: the read-only agent that reviews one packet and returns one JSON object.
- **Planted defect / benign twin**: a frozen diff with one known defect, and the same change made safe.

## 5. Locked decisions

- **L1** Grilling depth is forks (`itm_3d7a2b430181`): only questions whose paths fork are posted.
- **L2** The diff review takes the upstream's documented host route (DIFF-REVIEW.md:159-173): method text only, no packet builder or gate at review time. Rejected: running `build-packet.cjs` and `gate.cjs` on each slice, which starts a process per review and returns a second report format.
- **L3** Everything runs as Claude Code subagents on the subscription; `run-agents.cjs` and every API-key path are left out. Rejected: the upstream's delegate runner, which starts other agent CLIs.
- **L4** The upstream text is pinned by sha256 in `vendor/security-method.md`, and a test fails on drift (spec 7). Rejected: unpinned re-sync by `check-upstream.mjs`, which reads an installed copy this machine does not have.
- **L5** The security trigger and the per-slice hold (ADR 0103) are unchanged (spec 8), pending `itm_0b4f84759fe0` (per slice, per ticket or both), which `main` owns.
- **L6** The canonical term is **Security sweep**. Rejected: "security audit", which **Audit** already names.
- **L7** No path names the upstream (ADR 0011): `skills/security-diff-method/`, `skills/security-sweep/`, `vendor/security-method.md`.
- **L8** Nothing a Gate 1 sign-off needs lives only in a slice file.

The run's ADR is `docs/adr/NNNN-cloudflare-security-audit.md` (ADR NNNN), written by S1.

## 6. Assumed decisions

- **A1** Sweep delivery (`itm_779f7860344b`, blocking). Default: ship the 4 sweep scripts and the 6 helpers they load, unchanged, pinned, ~370KB. Trades away: "prompt text only", since foreign code that starts `git` processes ships in the plugin. Rejected: a prompt-only port (upstream calls it unsupported, and it loses dedupe and the baseline); a user-installed copy (not restorable from the plugin); diff review only (drops spec 5).
  Consequence: the pinned files carry no per-file provenance header, because a header would change bytes the scripts hash and embed into packets. Provenance sits in the ledger's `## Pinned files` table, with one header on each adapted file. This is a narrow exception to ADR 0011's "header in every vendored file", recorded in ADR NNNN. red team: a header in `instructions.md` would also land in `hostMethod()`, which is the diff method's text.
- **A2** Reviewer model (`itm_81695c398954`, plain; taken by `main` with `itm_0b4f84759fe0`). Default: Opus for `pilot:security-reviewer` and the sweep reviewer. Trades away: more subscription per security spawn (~30k tokens on Opus instead of Sonnet). Rejected: keep Sonnet.
- **A3** Contract clash (not a fork). Default: the contract's `## Report` and `## Verify` win. The upstream's severity maps 1:1 to CRITICAL-LOW. Blocking is critical, or high at confidence medium or above. Attacker, path and missing control go in the `Finding` cell. The 17 exclusions stay, and an exclusion beats the upstream's "What counts". Trades away: the upstream's JSON output and its own second check. Rejected: the upstream's JSON as a second report.
- **A4** The sweep has a driver agent, `pilot:security-sweeper` (Opus), and a reviewer agent, `pilot:sweep-reviewer` (Read, Grep, Glob only, Opus), at most 8 reviewers at once under the 13-agent ceiling. Rejected: the main session driving, which floods its context.
- **A5** The sweep writes outside the repository (`<scratchpad>/security-sweep-<repo>-<time>/`) and returns the `FINAL-REPORT.md` path and counts to the session that asked. No deck item and no tickets. Rejected: tickets from findings, as the **Audit** does, which is a later ticket.
- **A6** The driver follows each `next:` the merge prints, except a step that fetches (dependency check, round-2 dependency sources), which it lists as a gap. Rejected: advise.cjs's plan, because advise.cjs loads `scan-deps.cjs`.

## 7. Out of scope

The dependency check and any registry fetch; the six-phase audit; the threat-model writer; SARIF, Code Quality
and CI pipelines; the baseline feeding slice reviews; tickets from sweep findings; narrowing the security
trigger (a separate ticket, raised on `itm_81695c398954`); the bug finder and the language reviewers.

## 8. Slices

Width 1; longest stem 3

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | The security reviewer reviews a diff by Cloudflare's method | 1, 2, 3, 4, 7, 8 | `vendor/security-method.md` (new), `THIRD-PARTY-NOTICES.md`, `VENDOR.md`, `README.md`, `skills/security-diff-method/SKILL.md` (new), `agents/security-reviewer.md`, `vendor/toolbox.md`, `scripts/test/security-reviewer.test.mjs`, `scripts/test/security-method.test.mjs` (new), `docs/adr/NNNN-cloudflare-security-audit.md` (new), `docs/design/cloudflare-security-audit/evidence/` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |
| S2 | The pinned method tree plans units on a real repository | 2, 7 | `skills/security-sweep/method/**` (new), `vendor/security-method.md`, `VENDOR.md`, `scripts/vocabulary.mjs`, `scripts/test/security-method.test.mjs` | S1 (`vendor/security-method.md`, `security-method.test.mjs`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S2](slices/S2.md) |
| S3 | A security sweep names a planted defect | 5 | `skills/security-sweep/SKILL.md` (new), `agents/security-sweeper.md` (new), `agents/sweep-reviewer.md` (new), `agents/pilot.md`, `rules/orchestration.md`, `scripts/shipped-rules.json`, `scripts/test/pilot-agents.test.mjs`, `scripts/test/security-sweep.test.mjs` (new), `fixtures/security-sweep/**` (new), `vendor/security-method.md`, `VENDOR.md`, `GLOSSARY.md`, `GLOSSARY-LOG.md` | S2 (pinned method tree, `vendor/security-method.md`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S3](slices/S3.md) |

S1 is the walking skeleton: vetting, licence, method text, the agent and the before/after, end to end on one
reviewer. S2 and S3 share `vendor/security-method.md` and the pinned tree, so the stem is the whole run.
Spec 6 is the base, set when `feat/<slug>` is cut, and S1's verification checks it.

red team: the vocabulary guard scans every tracked file (`scripts/vocabulary.mjs:85`), and 29 upstream lines
use a retired word, so S2 owns an exception for `skills/security-sweep/method/`. Second find: `advise.cjs`
loads `scan-deps.cjs`, so it is out (A6). Third: `check-references.mjs`'s `skills?:` pattern matches only the
upstream `SKILL.md`, which is not shipped (0 hits in the shipped .md). Fourth: S1 must capture "before" on
the unchanged agent, so its first behaviour is the before run.

## 9. Acceptance evidence

1. `vendor/security-method.md` and `THIRD-PARTY-NOTICES.md` read; `build-vendor-ledger --check` exits 0.
2. §3 Comparison read at Gate 1.
3. `evidence/before.md` and `after.md`: the planted defect flagged after, 2 of 2 runs, benign false positives no higher.
4. `node --test scripts/test/security-method.test.mjs`: red on a 1-byte edit, green restored.
5. `/pilot:security-sweep fixtures/security-sweep` in a session: `FINAL-REPORT.md` names the planted defect.
6. `git merge-base --is-ancestor` of the overhaul's merge on `feat/cloudflare-security-audit`.

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1, 2, 3, 4, 7, 8 |
| S2 | planned | – | – | – | S1 | 2, 7 |
| S3 | planned | – | – | – | S2 | 5 |
| Feature | planned | `feat/cloudflare-security-audit` | – | – | S1-S3 | 1-8 |
