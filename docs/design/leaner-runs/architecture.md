# leaner-runs: plugins on because a repository declares them, Sonnet on security-only slices, 2.5-minute waits, live facts probed

## Overview

- **What changes**: A plugin is on in a repository because that repository says it needs it, not because it was switched on for every project. Before each planned job, a proposal lists what to add and what to drop, with the cost and the evidence. Routine security work can run on the cheaper model. Idle waits check in every 2.5 minutes instead of 2. Plans say how each live fact was measured.
- **Why**: Plugins switched on once for everything load into every session in every repository. On this machine that is about 12,700 tokens per call that no job here uses.
- **What you'll notice**: One proposal per planned job, answered Yes or Change. After it, sessions in each repository carry only what that repository needs.
- **Can it be undone**: Two-way door. Each change is one settings entry that a revert or one command restores. Nothing changes before your Yes.

## 1. Problem

Plugins are enabled where they were installed, at user scope, so every session in every repository loads all of them, and every crew agent inherits its session's set. On this machine 8 user-scope plugins cost 12.7k tokens and 68 skills per call; none is used in this repository (#249). The first ticket answered that with a run-time deny list, a patch; the user asked for the mechanism: a plugin is on because something declares the need. The other three costs stand as drawn: Opus on slices that only hit the security trigger (#250), 2-minute idle waits (#247), unprobed live facts in plans (#245).

## 2. Spec

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | `pilot plugins` prints, for the repository it runs in, every plugin that would load, each with the scopes that enable it (user, project, local), its skill count and MCP server count; it writes nothing. | Test, scratch home and repo: 4 plugins across 3 scopes → 4 rows with the right scopes and counts; every file byte-identical after. Run here: ≥ 8 rows. |
| 2 | A plugin that loads from no settings scope is listed with the source it comes from (account sync, built-in store), or `source unknown`; switching it off stays the user's. *assumed A8* | Run here: the 8 extras named, each with a source; probe found `~/.claude/plugins/synced/<id>/` (3) and `plugins/store/cc-plugin-*` (built-in). 0 rows without a source column. |
| 3 | Each plugin carries its evidence: used here (tool and skill names in this repository's and its worktrees' session transcripts, last 30 days, names only), used everywhere (the same names across all the user's projects, as the count of projects using it), and planned here (~~named in an open ticket or signed plan, or~~ matching a dependency or root file; *assumed: strike (timer default, itm_63b287680d0f)*). *practitioner: platform engineer, decide from use, not from install* *assumed A11* | Test with fixture transcripts holding a secret string: counts right, the secret in 0 output bytes; 3 fixture projects, a plugin used in 2: everywhere count 2; a fixture `package.json` with `@supabase/supabase-js` marks supabase planned here. |
| 4 | When a ticket enters planning in a repository with no list yet (no `enabledPlugins` in its committed `.claude/settings.json`), the pilot runs `pilot plugins --proposal` and posts one proposal thread, Yes / Change: add these, drop those, each with scope (committed by default) and cost; nothing changes before the Yes. With a list present, planning posts nothing; `pilot plugins` stays the user's to run any time. *assumed A12* | Test: `hasDeclaration` true for `enabledPlugins: {}`, false when absent; read: the planning step; run: the proposal here lists ≥ 8 drops, each with a scope and a cost; a second planning in a repository with a list posts 0 proposals. |
| 5 | On Yes, repository scopes are written with Claude Code's own `claude plugin enable\|disable --scope project\|local`: committed scope in the ticket's design tree, landing with its feature PR; local scope in the checkout. User scope is never written by the pilot: the proposal recommends the personal set (keep at user scope a plugin used in ≥ 2 projects; move the rest to the repositories that use them), the user chooses, and the proposal prints the commands the user runs at a terminal. *assumed A9* | Test: the proposal's command lines are argv-safe (`<name>@<market>` only) and 0 name `--scope user` as a pilot step; a plugin used in 2 projects is kept at user scope, one used in 1 other project is a drop with a move to it; run: one committed declaration in a scratch repository's `.claude/settings.json`. |
| 6 | On this machine, with the proposal for this repository applied, a pilot session's first call is at most 38k tokens (the user's answer on itm_e9d5405c282a: keep 38k, record the miss). **Missed: 39,467 measured**; the remainder is claude.ai connectors and this repository's chrome-devtools MCP, which plugin settings cannot switch off. *assumed A5* | `claude -p --model haiku --output-format stream-json --verbose` with the proposal's state as a `--settings` overlay: ≤ 38,000 summed, ≤ 50 skills; before 49.5k, 113 skills (probe 2026-12-13); QA 2026-12-13: 39,467, 45 skills: skills met, tokens missed by 1,467. |
| 7 | A slice whose only bar to Sonnet is the security trigger says `Model: sonnet`, its `Reviewers:` still naming `pilot:security-reviewer`; Opus stays for an assumed spec line, a diff past the small-diff limit, or a choice left open. *assumed A1* | `check-slices` test: a security-reviewed sonnet slice passes (red today, rule `model-security`); 0 `model-security` rules left. |
| 8 | Every in-turn idle wait the plugin prescribes uses `--timeout 2.5`: `rules/orchestration.md`, `agents/pilot-implementer.md`, `pilot-evidence-runner.md`, `pilot-opportunity-analyst.md`, `pilot-problem-analyst.md`. | `crew-wait.test.mjs` pins 2.5: red today, green after; a grep for the 2-minute form over `rules/` and `agents/` returns 0 lines (5 today). |
| 9 | A live idle `pilot wait-for --timeout 2.5` stays a foreground call and a marker still wakes it at once. | Exit 2 in < 180 s wall with no "moved to the background"; the mid-wait marker test in `deck/test/wait-for.test.mjs` stays green. |
| 10 | In `agents/pilot-architect.md`, each spec number or mechanism resting on a live system carries the probe that measured it. | Read: at most 1 added paragraph; no prose pin test (crew-tests-behaviour L5). |
| 11 | The architect lists facts it could not confirm, each assigned to a slice, and names a column in interface text only after a schema read. | Read: both rules, 2 sentences; `architect-deeper.test.mjs` stays green. |
| 12 | The global rules copy picks up 2.5 on the first session after the release installs, with no new code. | `install-rules.mjs --repair` on a scratch home: its rules root's `orchestration.md` holds `--timeout 2.5`: 1 file, 0 manual steps. |
| 13 | `agents/pilot-architect.md` and `agents/pilot-opportunity-analyst.md` each carry the agreed principle: "Design the mechanism, not the symptom. When a request names a symptom (too many, too slow, too costly), find what produces it and design that. A plan that only suppresses the symptom is named a patch and offered as the cheaper alternative with its cost, never as the default." | Read: 2 definitions hold it word for word. |

Line map from the first cut: old 4-9 are 7-12; old 1-3 (deny list, keep list, 38k) are superseded by 1-6.

## 3. Findings

- **Per-key merge, probed** 2026-12-13, Claude Code 2.1.346, 4 Haiku calls, init event as ground truth (`notes.md`): none 49.5k / 113 skills / 407 tools; vercel `false` 43.3k / 72 / 145; all 8 user plugins `false` 36.8k / 45 / 105; `pilot@pilot` `true` 58.2k / 144 / 483. A higher scope's key wins per plugin, both ways.
- **Standard files** (code.claude.com/docs/en/settings): project `.claude/settings.json` (committed, shared) and `.claude/settings.local.json` (git-ignored, personal) both take `enabledPlugins`; `extraKnownMarketplaces` in project settings lets a teammate be offered the marketplace, applied only after they trust the folder. `enabledPlugins` is not on the trust-gated list: a committed file already turns on any plugin a user has installed.
- `claude plugin enable|disable [plugin] --scope user|project|local` exists (`claude plugin disable --help`, 2.1.346): Claude Code writes its own files. Where `--scope project` writes in a linked worktree is **unconfirmed**: S3 owns it.
- Extras outside settings: `~/.claude/plugins/synced/<account>_<org>/` holds `cowork-plugin-management`, `mcpmarket-me`, `teach-me`; `~/.claude/plugins/store/` holds `cc-plugin-*` built-ins. 7 claude.ai connector servers load in every case; their switch is **unconfirmed**, reported by S1 as `source: claude.ai account`.
- Per role is not possible: the sub-agents page says `mcpServers` and `hooks` frontmatter are ignored for plugin subagents and there is no `plugins` field, so crew agents inherit the session's set. Per session works (each Start passes its own `--settings`).
- Transcripts: `~/.claude/projects/<path with separators as ->/*.jsonl`; worktrees get their own (`C--Users-jrylk-Projects-pilot-qa-ads-arch`). Tool calls carry `mcp__plugin_<plugin>_<server>__<tool>`; skills arrive as `<plugin>:<skill>`.
- The crew names `mcp__plugin_supabase_supabase` in `agents/pilot.md`, `pilot-implementer.md`, `pilot-qa.md` (7 hits): a crew-declared need.
- Writers of user settings today: `installSettings` via install and `pilot reach` only, run by the user, backup first, never overwriting a set value (`scripts/install-settings.mjs`).
- `bin/pilot.mjs` 766 lines (`bypass` dispatch :396 is the pattern); planning steps live in `skills/pilot-planning/SKILL.md` (181 lines).
- Lines 7-12: `scripts/check-slices.mjs:181-184` rule `model-security`, pinned at `check-slices.test.mjs:207-215`, rejected by ADR 0150; `skills/vertical-slicing/SKILL.md:70,92`. Waits at `rules/orchestration.md:77`, `pilot-implementer.md:98`, `pilot-evidence-runner.md:88`, `pilot-opportunity-analyst.md:104`, `pilot-problem-analyst.md:95`; `crew-wait.test.mjs:18`; parsers take decimals (`deck/wait-for.mjs:69`, `deck/wait.mjs:344`). Rules root refreshed by `hooks/hooks.json:43` → `repairRules`.
- Overlap: gate-tooling S4 edits `agents/pilot-implementer.md` (one line here); PR #256 deck UI only; the Stop-hook ticket shares nothing.

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Plugin report (`scripts/plugins.mjs`) | `pluginReport({ home, repo, now })`, `proposal(report)`, `main(argv)` | scope reads, installed and synced reads, counts, evidence join, proposal lines | local-substitutable (scratch home and repo) |
| Plugin evidence (`scripts/plugins-evidence.mjs`) | `evidence({ home, repo, since })`, `plannedHere({ repo })` | transcript scan (names only), dependency and root-file match | local-substitutable (fixture transcripts) |
| Slice check (`scripts/check-slices.mjs`) | `checkSlice(text)` | the model rule | in-process |
| Prose (rules, agents, skills) | headings and commands | — | no seam; `read`, the `crew-wait` pin |

Deletion test: without `plugins.mjs` the planning step would re-derive scopes by hand per ticket; evidence is a second module because transcripts are a secret-bearing input reviewed on their own. No fold slice.

## 4. Ubiquitous language

- **Declaration**: an `enabledPlugins` entry at project or local scope saying this repository needs a plugin.
- **Plugin report**: `pilot plugins`'s table: what loads here, from which scope, at what cost, on what evidence.
- **Plugin proposal**: the one Yes / Change thread posted at planning: adds and drops with scope and cost.
- **In-turn wait**: a foreground `pilot wait-for` or `pilot wait` an agent repeats while its run is live.
- **Probe**: the command or read that measured a live fact, cited beside it.

## 5. Locked decisions

- **L1**: a plugin is on because a scope declares it; the pilot changes no plugin at Start (the user, re-cut of Gate 1 itm_ac7d66196d2b). Rejected: the first cut's run-time deny list, a patch (L9).
- **L2**: declarations live in both native scopes, committed `.claude/settings.json` by default, `.claude/settings.local.json` for personal or temporary (the user, itm_08c742757b6c). Rejected: `.claude/pilot.json`, a file only the pilot reads.
- **L3**: evidence is what this repository's sessions used and what is about to be worked on here (the user, itm_1658ea99c1a2).
- **L4**: the pilot runs the report and posts one proposal when a ticket enters planning, once per repository: only while it has no list; the user may run it any time; nothing changes before Yes (the user, itm_1658ea99c1a2, amended itm_0bb09ce6de3f). Rejected: a proposal on every ticket.
- **L5**: depth is forks (the user, itm_92dffa79e129).
- **L6**: the rules root needs no change: SessionStart's repair refreshes it (spec 12).
- **L7**: the analysts' `pilot wait` counts as an in-turn wait; per-cell wait counts stay (ten waits now bound 25 min).
- **L8**: slug `leaner-runs` (main): `cheaper-crew` is the ADR 0150 run's.
- **L9**: the principle line is in, both definitions (the user, itm_3a90561248a8).
- **L10**: the other three jobs stay as drawn (the user, itm_27ec7ba225fb).
- **L11**: writes go through `claude plugin enable|disable`, never a pilot JSON writer. Rejected: merging settings files ourselves, a second owner of Claude Code's format.
- Superseded with the first cut: L1-L3 and L6 of 812cbf0d (deny keys, union enumeration, keep = no key, one shared settings file).
- The run's ADR is `docs/adr/0281-leaner-runs.md` (ADR 0281); the landing numbers it.

## 6. Assumed decisions

- **A1**: line 7 is built: ADR 0150's rejection amended, rule `model-security` deleted. Rejected: dropping it.
  Verdict: stands — assumed: Amend the ADR, itm_a9079ac6cc09 open
- **A2**: *superseded by L2*: keep list in `.claude/pilot.json`.
  Verdict: overturned: superseded by L2, declarations live in the native settings scopes
- **A3**: *superseded by L3 and spec 3*: with no file, keep what the crew names.
  Verdict: overturned: superseded by L3 and spec 3, evidence decides, no crew-named keep list
- **A4**: #250's and #247's "revert if" conditions go into the run's ADR as revisit triggers with the query to run; no code. Rejected: a `pilot doctor` check.
  Verdict: stands — assumed: In the ADR, itm_900b83cc6dfc open
- **A5**: QA on this machine with real settings; the bar (spec 6) is measured with the proposal as a `--settings` overlay, then for real once the user has run their user-scope commands. Rejected: a fixture home, which measures nothing real.
  Verdict: stands — assumed: This machine, real settings, itm_f115d6b09f74 open
- **A6**: reach is every session, per repository (deck default on itm_d437b22895cc). Rejected: runs only, the patch.
  Verdict: stands — deck default on itm_d437b22895cc, not a press
- **A7**: no run-time enforcement layer: runs carry what the scopes declare (itm_0bb09ce6de3f). Trades heavy runs until the user applies a proposal. Rejected: the deny overlay, a patch costing 1 slice.
  Verdict: stands — the user pressed System only, itm_0bb09ce6de3f
- **A8**: plugins loading from no settings scope, and connectors, are found and reported with their source; switching them off stays the user's (itm_843b1e275942).
  Verdict: stands — deck default on itm_843b1e275942, not a press
- **A9**: on Yes the pilot writes repository scopes only, through `claude plugin`: committed in the ticket's design tree by the architect, local in the checkout's git-ignored file; user scope only by the user's own `claude plugin disable --scope user` at a terminal, printed in the proposal. Rejected: a pilot user-settings writer, even with a backup.
  Verdict: stands — the proposal names each file its Yes writes, the shared checkout's git-ignored .claude/settings.local.json included
- **A10**: cost is static: skill count and MCP server count from each plugin's installed files, plus the last measured tokens where a probe recorded them. Rejected: one Haiku probe per plugin per planning (8 calls a ticket).
  Verdict: stands
- **A11**: 30 days of transcripts, tool and skill names only, nothing written: this repository's and its `<repo>-*` worktrees' for used here; all the user's projects for the personal set (used everywhere, counted in projects). Rejected: a usage hook, a broad-matcher hook the user's rules warn against.
  Verdict: stands — widened to all projects for the personal set on the user's words (itm_0bb09ce6de3f); names only, no hook
- **A12**: "a list exists" means the `enabledPlugins` key is present in the committed `.claude/settings.json`, even as `{}`, so a repository that declared it needs nothing is not asked again; a local-only list does not count. Rejected: non-empty only, which would re-ask a repository that declared none every ticket.
  Verdict: stands — the user's "if no list already exists"; an empty committed list counts, so a repo is asked once

Security frontier: the report reads user, project and local settings, installed and synced plugin lists, and transcripts across all projects, which may hold secrets: only `tool_use` names and skill ids leave the parser, never message text, and nothing is written. The proposal's commands are argv with ids shape-checked `[A-Za-z0-9._-]+@[A-Za-z0-9._-]+`, no shell. The pilot writes no user settings; a committed declaration reaches main only through the feature PR the user merges.

## 7. Out of scope

Turning off synced plugins and connectors (A8); a run-time deny layer (A7); per-role plugin sets (not possible); a `pilot doctor` regrowth check; measuring the 40% Sonnet share and savings (A4); a cross-repository ticket route.

## 8. Slices

Width 3; longest stem 3.

| Slice | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- |
| S1 `pilot plugins` shows what loads here and why | 1, 2 | `scripts/plugins.mjs` (new), `scripts/test/plugins.test.mjs` (new), `bin/pilot.mjs`, `docs/adr/0281-leaner-runs.md` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |
| S2 Each plugin shows its evidence here | 3 | `scripts/plugins-evidence.mjs` (new), `scripts/test/plugins-evidence.test.mjs` (new), `scripts/plugins.mjs` | S1 (plugins.mjs `pluginReport`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S2](slices/S2.md) |
| S3 Planning posts one plugin proposal | 4, 5, 6 | `scripts/plugins.mjs`, `scripts/test/plugins.test.mjs`, `skills/pilot-planning/SKILL.md`, `agents/pilot-architect.md`, `docs/OPERATING.md` | S2 (plugins.mjs), S6 (pilot-architect.md) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S3](slices/S3.md) |
| S4 Idle waits check in every 2.5 minutes | 8, 9, 12 | `rules/orchestration.md`, `agents/pilot-implementer.md`, `agents/pilot-evidence-runner.md`, `agents/pilot-opportunity-analyst.md`, `agents/pilot-problem-analyst.md`, `scripts/test/crew-wait.test.mjs` | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S4](slices/S4.md) |
| S5 A security-only slice runs on Sonnet | 7 | `skills/vertical-slicing/SKILL.md`, `scripts/check-slices.mjs`, `scripts/test/check-slices.test.mjs`, `docs/adr/0150-the-crews-model-is-chosen-per-role-and-per-slice.md` | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S5](slices/S5.md) |
| S6 Plans cite probes and design the mechanism | 10, 11, 13 | `agents/pilot-architect.md`, `agents/pilot-opportunity-analyst.md` | S4 (pilot-opportunity-analyst.md) | `pilot:security-reviewer` | [S6](slices/S6.md) |

Walking skeleton: S1, the real scopes and plugin folders read into one table on this machine.

red team: (1) The first cut's S1 rested on an unprobed merge; probed now (§3), so S3's overlay measurement is sound. (2) `--scope project` in a linked worktree may write the main checkout's file: S3's first behaviour probes it in a scratch repository with a worktree before the architect step is written. (3) S3 and S6 both edit `pilot-architect.md`: S3 comes after S6. (4) S4 and S6 both edit `pilot-opportunity-analyst.md`: S6 after S4. (5) A transcript line can be megabytes: S2 streams lines and parses only those holding `tool_use`. (6) `bin/pilot.mjs` at 766 lines: S1 adds dispatch and help only, ≤ 15 lines. (7) "Planned here" by name match could flag `stripe` from an unrelated `stripe-ansi` dependency: S2 matches whole scoped package names and root entries, and the proposal shows the match so the user can say Change.

## 9. Acceptance evidence

1. `pilot plugins` here lists the 8 user-scope plugins with scope `user`, the 8 extras with their source, counts beside each, and changes no file (spec 1, 2).
2. Its evidence columns show 0 uses here for the 8 and supabase as crew-named (3).
3. The planning proposal for a ticket here: 8 drops at user scope as printed commands, each with its cost; Yes on a scratch repository writes one declaration in its committed settings (4, 5).
4. With the proposal as a `--settings` overlay, the first call is ≤ 38k, the user's bar (itm_e9d5405c282a); missed at 39,467 and recorded as a miss (6).
5. `check-slices` passes a sonnet slice with `pilot:security-reviewer` (7).
6. `pilot wait-for --timeout 2.5` exits 2 in < 180 s, foreground; the 2-minute form greps to 0; the scratch rules root holds 2.5 (8, 9, 12).
7. The architect and analyst definitions, read: probes, unconfirmed facts, the principle (10, 11, 13).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1, 2 |
| S2 | planned | – | – | – | S1 | 3 |
| S3 | planned | – | – | – | S2, S6 | 4, 5, 6 |
| S4 | planned | – | – | – | – | 8, 9, 12 |
| S5 | planned | – | – | – | – | 7 |
| S6 | planned | – | – | – | S4 | 10, 11, 13 |
| leaner-runs | planned | feat/leaner-runs | – | – | S1-S6 | 1-13 |
