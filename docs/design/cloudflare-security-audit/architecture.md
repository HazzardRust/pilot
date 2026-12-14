# cloudflare-security-audit: Cloudflare's security method in the review and as an on-request sweep

Ticket `itm_8f357ba59816` · base `hazzardrust-pilot` (12da6d06; the build is cut after code-review-overhaul lands) · ADR NNNN

## Overview

- **What changes**: security is checked once per feature, on its whole change, by Cloudflare's published
  method. A new command sweeps a whole repository for security defects on request.
- **Why**: today a generic checklist runs on most parts of a feature. It was never measured, and nothing
  can look at a whole codebase at once.
- **What you'll notice**: fewer security checks, each naming the attacker, the path and the missing control.
  The final sign-off says what the security check found. A sweep hands back one report.
- **Can it be undone**: two-way door. Prompt files, two helper roles and a pinned copy of Cloudflare's
  scripts are added; no data moves. Parts of a feature now merge before any security look.

## 1. Problem

The user wants `github.com/cloudflare/security-audit-skill` brought into pilot. It has a diff security review,
and the rest of the skill set is aimed at full codebase sweeps. Today pilot's security review is one agent,
`agents/security-reviewer.md`, adapted from ECC 2.2.0. It runs per slice, and only when a slice hits the
security trigger.

## 2. Spec

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | The upstream is vetted at a pinned commit before anything is adopted. | `vendor/security-method.md` vetting table covers ships, hooks, credentials, network, process starts and licence, at commit `b76cf16`; `THIRD-PARTY-NOTICES.md` has 1 new MIT row with the full text; `node scripts/build-vendor-ledger.mjs --check` exits 0. |
| 2 | Nothing adopted calls the network, carries a credential or adds a hook. | 0 new entries in `hooks/hooks.json`. In the shipped upstream files: 0 hits for `fetch(`, `require("http")`, `require("https")` or `require("net")`, and 1 URL literal (gate.cjs's SARIF `$schema`), listed as data. `scan-deps.cjs`, `advise.cjs`, `run-agents.cjs`, `delegate/`, `bench/` and the CI examples: 0 files shipped. |
| 3 | Today's security reviewer is compared with the upstream piece by piece, each with adopt, keep or delete. | §3 Comparison: every section of `agents/security-reviewer.md` on `feat/code-review-overhaul@dbd4368` has a row anchored file:line (17 rows), signed at Gate 1. |
| 4 | The security reviewer reviews a diff by the upstream's method. practitioner: AppSec eval lead (precision on a benign change counts as much as recall). | Before/after on 2 frozen diffs, a planted defect and its benign twin, 2 runs per arm per diff (8 spawns). Bar: after flags the planted defect at its file:line, blocking, in 2 of 2 runs, and after's false positives on the benign twin are no more than before's. |
| 5 | `/pilot:security-sweep` runs the upstream unit review on a repository on request. | Run on `fixtures/security-sweep/` (1 planted defect). Bar: `FINAL-REPORT.md` names the defect at its file:line; the report lists every step as run or as a gap; 0 network calls (the dependency check is never run). |
| 6 | Built after code-review-overhaul lands. | `git merge-base --is-ancestor <overhaul merge sha> feat/cloudflare-security-audit` exits 0. |
| 7 | The adopted upstream text cannot drift unseen. practitioner: upstream's host contract (DIFF-REVIEW.md:163, "check their hashes"). | `scripts/test/security-method.test.mjs` fails when 1 byte of a pinned file changes (shown red, then green); the diff method's text equals `hostMethod()` + `reviewerSection()` of the pinned tree. |
| 8 | *reversed by L9*: security review runs once per ticket, on the whole feature diff, beside the principles review; no slice spawns `pilot:security-reviewer`. | A feature whose diff hits the trigger gets exactly 1 security-reviewer spawn after its last slice (shown on this run's own conclusion); `integrate` lands a slice with 0 security trailers (test); 0 `pilot:security-reviewer` mentions in `vertical-slicing`'s Reviewers field and the implementer's review step. |
| 9 | Every Gate 2 says what the per-ticket security review found. | `deck/gate2-evidence.mjs` refuses a gate2 with 0 `Security:` lines, on both paths (test); the line is a verdict or `not triggered`. |
| 10 | A short-path ticket gets the same review, spawned by the pilot before its gate2 (L12). | `agents/pilot.md`'s short path names the spawn; a blocking finding becomes 1 added fix slice (read). |
| 11 | The per-ticket diff review runs on one real pull request of the user's, for a qualitative look (L13). | QA, in a throwaway read-only worktree of `electrical-sales`: 1 PR reviewed, its findings reported (0 is an acceptable outcome), 0 files changed or fixed there (`git status --porcelain` empty before and after). No sweep is run there. |
| 12 | *added* (per-ticket security review, MEDIUM): a gate2 saying `Security: not triggered` is refused when the feature diff changes a path the trigger names; a malformed `Security:` value is refused. | `deck/test/gate2-evidence.test.mjs`: red then green on a diff touching `agents/`, a docs-only diff passes, `Security: TODO` refused (S6). |

Agreed with `main` as the working spec. A1, A2 and A7 were settled by the user (L10-L12). Main accepted 7 as an
implied line. The user reversed 8 (`itm_0b4f84759fe0`), and 9 and 10 follow from it. 11 is the user's QA environment (L13).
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

Per-slice security sites L9 removes (all at dbd4368): `skills/vertical-slicing/SKILL.md:69` (the Reviewers field),
`agents/pilot-implementer.md:132,154`, `agents/pilot-architect.md:243-244`, `skills/pilot-slices/SKILL.md:32-34`
(the hold), `scripts/trailers.mjs:10,40-47` and `scripts/integrate.mjs:61,462` (`assertSecurityVerdict`),
`agents/pilot-fundamentalist.md:320-324` and `skills/pilot-concluding/SKILL.md:24-26` (the `consider` row and
its spawn), and the tests `integrate-slice-commit.test.mjs:127-140,223-233`, `integrate-record-trailers.test.mjs`,
`security-trigger.test.mjs` and `check-slices.test.mjs:206-207`. The whole-feature step is
`skills/pilot-concluding/SKILL.md:12-16`: the co-pilot spawns the fundamentalist and QA in one message. The short
path (`agents/pilot.md:146-149`, ADR 0168) spawns neither. `deck/gate2-evidence.mjs:64-68` checks a gate2's
lines, `Gate:` on the short path. Kept: QA's fix reviews (`agents/pilot-qa.md:200,208`) and the security items
in the language checklists.

**Overlap with code-review-overhaul's pivot** (bug finder moved to one whole-feature pass; not yet on its
pushed branch): the same step (`skills/pilot-concluding/SKILL.md`, `agents/pilot-co-pilot.md`), the same
per-slice removals (`agents/pilot-implementer.md` review step, `skills/pilot-slices/SKILL.md`), `agents/pilot.md`
and `deck/lane-ticket.mjs`. This run is cut after it lands, so S4 and S5 are written against its landed text and
re-read it at the cut (red team).

**Comparison** (spec 3; pilot column is `agents/security-reviewer.md` at dbd4368)

| Piece | Pilot | Upstream | Verdict |
| --- | --- | --- | --- |
| Model | `:5` sonnet | strongest model, high effort | adopt Opus (L10) |
| Preloads | `:6` code-review, security-precedents | – | keep, add `pilot:security-diff-method` |
| Prompt Defense Baseline | `:17-24` | – | keep |
| Shell rules | `:26-29` | – | keep |
| Role line | `:31-33` | instructions.md rules | delete, upstream's |
| Core Responsibilities | `:35-42` | "What counts" | delete, upstream's |
| `npm audit` on a manifest change | `:44-50` | dependency check (network) | keep, upstream's not taken; the one exception to the method's no-network rule (FUND-F1: user kept it on the gate2 thread itm_be8263281036, over itm_e2580f313675's timer default) |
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
| Per-ticket security review | spawned once on `feat/<slug>` against its base after the last slice (co-pilot beside the principles review; pilot on the short path) → kept findings to QA or a fix slice; a `Security:` line on the gate2 | the per-slice hold, the `consider` row, the trigger on a slice | in-process |
| Gate 2 evidence | `gate2EvidenceGaps(ticket, { body, walkthrough })` in `deck/gate2-evidence.mjs` → gaps, now including a missing `Security:` line | – | in-process |
| Security reviewer | `pilot:security-reviewer` spawned on a diff → contract `## Report` rows + a verdict | the diff method, precedents, contract, agent-config checklist, field map | in-process |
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
- **L2** The diff review takes the upstream's documented host route (DIFF-REVIEW.md:159-173): method text only, no packet builder or gate at review time. Rejected: running `build-packet.cjs` and `gate.cjs` per review, which starts a process each time and returns a second report format.
- **L3** Everything runs as Claude Code subagents on the subscription; `run-agents.cjs` and every API-key path are left out. Rejected: the upstream's delegate runner, which starts other agent CLIs.
- **L4** The upstream text is pinned by sha256 in `vendor/security-method.md`, and a test fails on drift (spec 7). Rejected: unpinned re-sync by `check-upstream.mjs`, which reads an installed copy this machine does not have.
- **L5** The planted-defect pair (a defect and its harmless twin, in a scratch repository on this machine) is the pass/fail bar for spec 4 and 5. Rejected: a real repository as the bar, because its true defects are unknown.
- **L6** The canonical term is **Security sweep**. Rejected: "security audit", which **Audit** already names.
- **L7** No path names the upstream (ADR 0011): `skills/security-diff-method/`, `skills/security-sweep/`, `vendor/security-method.md`.
- **L8** Nothing a Gate 1 sign-off needs lives only in a slice file.
- **L9** Per ticket only (`itm_0b4f84759fe0`, "we already have enough review per-slice"). Security review runs once per ticket on the whole feature diff with the diff method, beside the principles review. The per-slice `pilot:security-reviewer` spawn and its integrate hold are removed, and ADR NNNN supersedes ADR 0103. The per-slice language reviewers and their checklists' security items stay.
  overridden: the pilot recommended Both — a slice touching hooks, shell, auth or input merges with no dedicated security look and findings arrive after later slices build on it
- **L10** Opus for the per-ticket security review and the sweep's reviewers (`itm_81695c398954`, the user's press). Trades away: more subscription per spawn. Rejected: Sonnet.
- **L11** Sweep delivery (`itm_779f7860344b`, the user's press, A1's default): the 4 sweep scripts and the 6 helpers they load ship unchanged, pinned, with the 26 markdown files they read: ~678KB shipped (the 10 scripts ~372KB; ~370KB was the scripts alone, corrected at QA, FUND-N4). `scan-deps.cjs`, `advise.cjs`, `run-agents.cjs`, `delegate/`, `bench/` and the CI examples do not ship. The pinned files carry no per-file provenance header, because one would change bytes the scripts hash and embed (a header in `instructions.md` would also land in `hostMethod()`). Provenance sits in the ledger's `## Pinned files` table; ADR NNNN records the narrow exception to ADR 0011. Rejected: a prompt-only port, a user-installed copy, diff review only.
- **L12** A short-path ticket gets the per-ticket review too (`itm_99ccd584c603`, the user's press, A7's default). The pilot spawns it after the last integration and before the gate2. A blocking finding becomes one added fix slice, and the ticket stays short. Rejected: no security review on the short path.

- **L13** QA environment (`itm_a107c9c30806`, the user's words): the per-ticket diff security review on one real pull request of `C:/Users/jrylk/Projects/electrical-sales`, read-only in a throwaway worktree, as a qualitative look. Findings are reported, and nothing there is changed or fixed. No sweep runs there (the user refused its cost, ~90-120 Opus agents). Rejected: a full or one-area sweep of that repository.

The run's ADR is `docs/adr/NNNN-cloudflare-security-audit.md` (ADR NNNN), written by S1, superseding ADR 0103.

## 6. Assumed decisions

- **A1** Settled as L11.
  Verdict: stands — settled by the user's press on itm_779f7860344b, L11
- **A2** Settled as L10.
  Verdict: stands — settled by the user's press on itm_81695c398954, L10
- **A3** Contract clash (not a fork). Default: the contract's `## Report` and `## Verify` win. The upstream's severity maps 1:1 to CRITICAL-LOW. Blocking is critical, or high at confidence medium or above. Attacker, path and missing control go in the `Finding` cell. The 17 exclusions stay, and an exclusion beats the upstream's "What counts". Trades away: the upstream's JSON output and its own second check. Rejected: the upstream's JSON as a second report.
  Verdict: stands — the user kept the review contract and its exclusions in the code-review-overhaul pivot, so the contract's Report and Verify are what every reviewer reports by
- **A4** The sweep has a driver agent, `pilot:security-sweeper` (Opus), and a reviewer agent, `pilot:sweep-reviewer` (Read, Grep, Glob only, Opus), with at most 8 reviewers at once under the 13-agent ceiling. Rejected: the main session driving, which floods its context.
  Verdict: stands — a sweep is run on request, outside a run; 8 reviewers plus its driver stay under the thirteen-agent ceiling only then, so the skill says not to start one while a run is live
- **A5** The sweep writes outside the repository (`<scratchpad>/security-sweep-<repo>-<time>/`) and returns the `FINAL-REPORT.md` path and counts to the session that asked. No deck item, no tickets. Rejected: tickets from findings, as the **Audit** does, which is a later ticket.
  Verdict: stands — the user asked for findings as a report with nothing changed (itm_a107c9c30806); a report is a record, not tickets
- **A6** The driver follows each `next:` the merge prints, except a step that fetches (dependency check, round-2 dependency sources), which it lists as a gap. Rejected: advise.cjs's plan, because advise.cjs loads `scan-deps.cjs`.
  Verdict: stands — the user's standing rule is no network call back to a vendor; a skipped fetching step logged as a gap keeps it visible
- **A7** Settled as L12.
  Verdict: stands — settled on itm_99ccd584c603, L12
- **A8** The per-ticket review runs only when the feature diff hits the security trigger (the trigger list in `vertical-slicing` now reads on the feature diff). The gate2 then says `Security: not triggered`. A blocking finding is a kept finding by rule, never weighed away. On the full path it goes to QA; on the short path it becomes a fix slice. Trades away: no security look at all on a feature that touches none of the trigger. Rejected: every ticket, a spawn on pure docs work.
  Verdict: stands — the user chose per ticket only for cost (itm_0b4f84759fe0); a ticket whose diff trips no trigger pays nothing and its gate2 says so
- **A9** Settled as L13. The planted pair stays the pass/fail bar for spec 4 and 5 (L5; `main`'s assumption, not objected to).
  Verdict: stands — settled by the user's words on itm_a107c9c30806, L13

## 7. Out of scope

The dependency check and any registry fetch; the six-phase audit; the threat-model writer; SARIF, Code Quality
and CI pipelines; the baseline feeding reviews; tickets from sweep findings; narrowing the trigger list; the bug
finder and the language reviewers; QA's fix reviews (`agents/pilot-qa.md:200,208`) are unchanged.

## 8. Slices

Width 2; longest stem 3

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | The security reviewer reviews a diff by Cloudflare's method | 1, 2, 3, 4, 6, 7 | `vendor/security-method.md` (new), `THIRD-PARTY-NOTICES.md`, `VENDOR.md`, `README.md`, `skills/security-diff-method/SKILL.md` (new), `agents/security-reviewer.md`, `vendor/toolbox.md`, `scripts/test/security-reviewer.test.mjs`, `scripts/test/security-method.test.mjs` (new), `docs/adr/NNNN-cloudflare-security-audit.md` (new), `docs/design/cloudflare-security-audit/evidence/` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |
| S4 | A feature's whole diff gets one security review, and Gate 2 says what it found | 8, 9, 10, 11 | `skills/pilot-concluding/SKILL.md`, `agents/pilot-co-pilot.md`, `agents/pilot-fundamentalist.md`, `agents/pilot.md`, `skills/pilot-slices/SKILL.md`, `deck/gate2-evidence.mjs`, `deck/test/gate2-evidence.test.mjs`, `scripts/test/security-trigger.test.mjs` | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S4](slices/S4.md) |
| S2 | The pinned method tree plans units on a real repository | 2, 7 | `skills/security-sweep/method/**` (new), `vendor/security-method.md`, `VENDOR.md`, `scripts/vocabulary.mjs`, `scripts/test/security-method.test.mjs` | S1 (`vendor/security-method.md`, `security-method.test.mjs`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S2](slices/S2.md) |
| S5 | A slice integrates with no security verdict | 8 | `scripts/trailers.mjs`, `scripts/integrate.mjs`, `scripts/test/integrate-slice-commit.test.mjs`, `scripts/test/integrate-record-trailers.test.mjs`, `skills/pilot-slices/SKILL.md`, `agents/pilot-implementer.md`, `skills/vertical-slicing/SKILL.md`, `agents/pilot-architect.md`, `scripts/check-slices.mjs`, `scripts/test/check-slices.test.mjs`, `docs/adr/0103-integration-holds-for-the-security-verdict.md` | S4 (`skills/pilot-slices/SKILL.md`; the per-ticket review exists before the hold goes) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S5](slices/S5.md) |
| S3 | A security sweep names a planted defect | 5 | `skills/security-sweep/SKILL.md` (new), `agents/security-sweeper.md` (new), `agents/sweep-reviewer.md` (new), `agents/pilot.md`, `rules/orchestration.md`, `scripts/shipped-rules.json`, `scripts/test/pilot-agents.test.mjs`, `scripts/test/security-sweep.test.mjs` (new), `fixtures/security-sweep/**` (new), `vendor/security-method.md`, `VENDOR.md`, `GLOSSARY.md`, `GLOSSARY-LOG.md` | S2 (pinned method tree, `vendor/security-method.md`), S4 (`agents/pilot.md`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S3](slices/S3.md) |

S1 is the walking skeleton: vetting, licence, method text, the agent and the before/after, end to end on one
reviewer. S4 runs beside it: it moves where the reviewer is spawned, not what it reads. S5 removes the hold only
after S4 has added the per-ticket review, so no integrated state has neither. Spec 6 is the base, set when
`feat/<slug>` is cut, and S1's verification checks it. This run's own slices still name the security reviewer,
because they run under the installed plugin, which keeps the per-slice rule until this run lands.

red team:
- The vocabulary guard scans every tracked file (`scripts/vocabulary.mjs:85`), and 29 upstream lines use a retired word, so S2 owns an exception for `skills/security-sweep/method/`.
- `advise.cjs` loads `scan-deps.cjs`, so it stays out (A6).
- `check-references.mjs`'s `skills?:` pattern matches only the upstream `SKILL.md`, which does not ship (0 hits in the shipped .md).
- S1 must capture "before" on the unchanged agent, so its first behaviour is the before run.
- S4 and S5 both edit `skills/pilot-slices/SKILL.md` (short path, hold), hence the `after`.
- S3 and S4 both edit `agents/pilot.md` (Agent list, short path), hence the `after`.
- The overhaul's pivot edits the same concluding step and per-slice review text. S4 and S5 re-read the landed text at the cut, and a pivot that removes the `consider` row first shrinks S4.

## 9. Acceptance evidence

QA (L13): the planted pair as the bar (L5), then one `electrical-sales` PR read-only in a throwaway worktree, on the subscription.

1. `vendor/security-method.md` and `THIRD-PARTY-NOTICES.md` read; `build-vendor-ledger --check` exits 0.
2. §3 Comparison read at Gate 1.
3. `evidence/before.md` and `after.md`: the planted defect flagged after in 2 of 2 runs; benign false positives no higher.
4. `node --test scripts/test/security-method.test.mjs`: red on a 1-byte edit, green restored.
5. A feature in the scratch repo: its slices integrate with no security trailer; one security review on the whole diff flags the planted defect; the gate2 is refused without a `Security:` line.
6. `/pilot:security-sweep` on the scratch repo: `FINAL-REPORT.md` names the planted defect, and the twin is not flagged.
7. On `electrical-sales`: one real PR's security review, its findings read by the user, `git status` unchanged there.
8. `git merge-base --is-ancestor` of the overhaul's merge on `feat/cloudflare-security-audit`.

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1, 2, 3, 4, 6, 7 |
| S4 | planned | – | – | – | – | 8, 9, 10, 11 |
| S2 | planned | – | – | – | S1 | 2, 7 |
| S5 | planned | – | – | – | S4 | 8 |
| S3 | planned | – | – | – | S2, S4 | 5 |
| S6 | added | – | – | – | S4, S5 | 12 |
| Feature | planned | `feat/cloudflare-security-audit` | – | – | S1-S5 | 1-11 |
