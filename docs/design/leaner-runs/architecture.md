# leaner-runs: other plugins off in runs, Sonnet on security-only slices, 2.5-minute waits, live facts probed

## Overview

- **What changes**: A pilot session no longer loads the user's other plugins, unless the repository keeps one on. Slices whose only risk is security can run on the cheaper model. Idle waits check in every 2.5 minutes instead of 2. Plans record how each live fact was measured.
- **Why**: Every call in a run carried about 12,700 tokens of plugins nobody used. Idle polling and the stronger model on routine security slices cost more than they returned.
- **What you'll notice**: A run's first call is about a quarter smaller. Plain sessions keep every plugin. Plans list the facts nobody could confirm and who checks each.
- **Can it be undone**: Two-way door. A revert restores today's settings, waits and model rule. Nothing stored changes shape.

## 1. Problem

A pilot run costs more than it must in four places (GitHub #245, #247, #249, #250). Its session loads every plugin the user enabled: 49.9k tokens on the first call, 37.2k with the seven unused ones off (#249). Slices that only hit the security trigger run on Opus; 48 of 98 Opus slices on one repository gave security as the reason (#250). In-turn idle waits poll every 2 minutes where 2.5 stays under Claude Code's 180 s backgrounding (#247). The architect pins numbers and column names on live systems it has not probed (#245).

## 2. Spec

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | A session opened by `pilot start` or the deck's Start gets `false` in its run settings for every other plugin it would load: keys `true` in `~/.claude/settings.json`, the repository's `.claude/settings.json` and `.claude/settings.local.json`, and every key in `~/.claude/plugins/installed_plugins.json` (an installed plugin with no entry loads by `defaultEnabled`). Only `start-settings.json` is written. *practitioner: Claude Code admin, enumerate what loads, not what is listed* | `runSettings` test, scratch home and repo: 3 enabled + 1 installed-only → all 4 `false`, `pilot@pilot` `true`; red before, green after. User settings byte-identical after a Start: 1 assertion. |
| 2 | A plugin on the repository's keep list gets no key at all, so it stays as the user has it; a keep list never turns on a plugin the user disabled. *assumed A2, A3* | Same test: kept plugin absent from `enabledPlugins`; a kept plugin the user set `false` stays absent (not `true`). 2 cases. |
| 3 | A pilot run session's first call is at most 38k tokens of context. | `claude -p --model haiku --settings <start-settings.json> --output-format json`, input + cache tokens summed: ≤ 38,000; before 49.9k on this machine. 1 measured call each side. |
| 4 | A slice whose only bar to Sonnet is the security trigger says `Model: sonnet`, its `Reviewers:` still naming `pilot:security-reviewer`; Opus stays for an assumed spec line, a diff past the small-diff limit, or a choice left open. *assumed A1* | `check-slices` test: a security-reviewed sonnet slice passes (red today, rule `model-security`); skill text and its worked example say so; 0 `model-security` rules left. |
| 5 | Every in-turn idle wait the plugin prescribes uses `--timeout 2.5`: `rules/orchestration.md`, `agents/pilot-implementer.md`, `pilot-evidence-runner.md`, `pilot-opportunity-analyst.md`, `pilot-problem-analyst.md`. | `crew-wait.test.mjs` with `IN_TURN_WAIT` at 2.5: red on today's bodies, green after; a grep for the 2-minute form over `rules/` and `agents/` returns 0 lines (5 today). |
| 6 | A live idle `pilot wait-for --timeout 2.5` stays a foreground call and a marker still wakes it at once. | Exit 2 in < 180 s wall with no "moved to the background"; the existing mid-wait marker test in `deck/test/wait-for.test.mjs` stays green. |
| 7 | In `agents/pilot-architect.md`, each spec number or mechanism resting on a live system carries the probe that measured it. | Read: the definition says so in at most 1 added paragraph; no prose pin test (crew-tests-behaviour L5). |
| 8 | The architect lists facts it could not confirm, each assigned to a slice, and names a column in interface text only after a schema read. | Read: the definition says both rules, 2 sentences; `architect-deeper.test.mjs` stays green. |
| 9 | The global rules copy picks up 2.5 on the first session after the release installs, with no new code. *practitioner: release engineer, the installed copy is what agents read* | `node scripts/install-rules.mjs --repair` against a scratch home with a stale root: `rules-root/.claude/rules/orchestration.md` holds `--timeout 2.5`: 1 file, 0 manual steps. |

## 3. Findings

- `deck/run-env.mjs:54-67` `runSettings(level, pluginRoot, { home, env })` builds `enabledPlugins: { 'pilot@pilot': true }`; `startArgs` (:80-93) writes it to one file, `~/.claude/pilot/start-settings.json`, renamed into place, and passes `--settings <file>`. Callers: `deck/session.mjs:128` (`argsFor(reach, { home, env, repo })`), `bin/pilot.mjs:360-361`; `runEnv` (:106) uses only `.env`.
- Per-key merge, inferred from today: `~/.claude/settings.json` holds `"pilot@pilot": false` (probed 2026-12-13) and the flag's `true` loads the pilot, while the other plugins stay loaded (#249's 49.9k was a run session). The docs say `--settings` sits above user, project and local (code.claude.com/docs/en/settings) but not how object keys merge. The `false` direction is **unconfirmed**: S1 owns it (behaviour 3).
- `~/.claude/plugins/installed_plugins.json` is `{ version: 2, plugins: { "<name>@<market>": [...] } }` here (11 keys, `github@anthropic-plugin-directory` installed with no `enabledPlugins` entry); an undocumented format, read leniently.
- The crew names a non-pilot plugin's tools: `mcp__plugin_supabase_supabase` in `agents/pilot.md`, `pilot-implementer.md`, `pilot-qa.md` (7 hits); `chrome-devtools` and `deck` are the pilot's own.
- `deck/test/start-session.test.mjs:308,314` compare the written file to `runSettings(level)` with the real home: on a machine with plugins the two would differ once S1 reads a home.
- `scripts/check-slices.mjs:181-184` rule `model-security` refuses sonnet beside `pilot:security-reviewer`; pinned at `scripts/test/check-slices.test.mjs:207-215`. ADR 0150 lists "precision alone decides, security-trigger slices included" as rejected. `skills/vertical-slicing/SKILL.md:70` (Model row), :92 (worked example giving the trigger as its opus reason; `check-slices` checks that example). `agents/pilot.md:259` Models row stays true.
- Waits: `rules/orchestration.md:77`, `agents/pilot-implementer.md:98`, `pilot-evidence-runner.md:88` (`wait-for --timeout 2`); `pilot-opportunity-analyst.md:104`, `pilot-problem-analyst.md:95` (`pilot wait --timeout 2`). `scripts/test/crew-wait.test.mjs:18` `IN_TURN_WAIT`. Both parsers take decimals: `deck/wait-for.mjs:69`, `deck/wait.mjs:344`.
- Rules root: `hooks/hooks.json:43` runs `install-rules.mjs --repair` at SessionStart; `repairRules` (:284) reinstalls the plugin's rules into `rootRules({ home })` per the reach plan, ledger-guarded; a user-edited copy is named, never overwritten.
- `agents/pilot-architect.md` (303 lines): no probe or schema-read rule today; `scripts/test/architect-deeper.test.mjs` pins only section order.
- Overlap: gate-tooling S4 edits `agents/pilot-implementer.md` (our S3 changes one line there); PR #256 changes deck UI only; itm_70fd1fc9d460 (Stop hook) shares nothing.

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Run settings (`deck/run-env.mjs`) | `runSettings(level, pluginRoot, { home, env, repo })`, `startArgs(reach, { home, env, repo })` | plugin enumeration across 4 files, key validation, keep list read: one internal `pluginsOff` | local-substitutable (scratch home and repo) |
| Slice check (`scripts/check-slices.mjs`) | `checkSlice(text)` | the model rule | in-process |
| Prose (rules, agents, skill) | headings and commands | — | no seam; `read`, plus the existing `crew-wait` pin |

Deletion test: removing `runSettings` puts settings assembly back into two callers; it earns its keep. `pluginsOff` stays private: one adapter, no second caller. No fold slice.

## 4. Ubiquitous language

- **Run settings**: the JSON `startArgs` writes and passes as `--settings`; the only file a Start writes.
- **Other plugin**: any plugin key but `pilot@pilot` the session would load.
- **Keep list**: plugin names a repository leaves as the user has them in its runs.
- **In-turn wait**: a foreground `pilot wait-for` or `pilot wait` an agent repeats while its run is live.
- **Probe**: the command or read that measured a live fact, cited beside the fact.

## 5. Locked decisions

- **L1**: other plugins go off by `false` keys in the run settings only; user and repository settings are read, never written. Rejected: editing user settings per run (shared with plain sessions and other runs).
- **L2**: the set is the union of enabled keys in user, project and local settings and installed keys; unreadable or malformed files read as empty; a key not matching `<name>@<market>` (`[A-Za-z0-9._-]+@[A-Za-z0-9._-]+`) is dropped. Rejected: user settings alone, which misses project-enabled and `defaultEnabled` plugins.
- **L3**: keeping means writing no key. Rejected: writing `true`, which would let a repository file turn on a plugin the user disabled.
- **L4**: depth is forks (the user, itm_92dffa79e129): questions only where paths fork; the rest stand assumed.
- **L5**: the rules root needs no change: SessionStart's repair refreshes it from the installed version (spec 9). Rejected: a refresh step in the release.
- **L6**: the run settings stay one file; with a keep list it differs per repository, so two Starts in different repositories within the same second can race. Tradeoff accepted: the worst case is one session with a plugin on or off wrongly, no privilege. Rejected: a file per repository, which reshapes the archive's switch row (`deck/archive-kinds/switches.mjs`).
- **L7**: the analysts' `pilot wait --timeout 2` counts as an in-turn wait; per-cell wait counts stay (ten waits now bound 25 min, not 20). Rejected: rescaling counts, more prose for 5 minutes.
- **L8**: slug `leaner-runs` (main, 2026-12-13): `cheaper-crew` is taken by the run behind ADR 0150.
- The run's ADR is `docs/adr/NNNN-leaner-runs.md` (ADR NNNN); the landing numbers it.

## 6. Assumed decisions

- **A1**: line 4 is built: ADR 0150's rejection is amended, rule `model-security` deleted, the skill's Model row and worked example rewritten. Trades weaker authoring on auth and input slices, still gated by the security reviewer. Rejected: dropping line 4 (#250 stays open, implementer stays 31.8% of spend on Opus).
  Verdict: stands — assumed: Amend the ADR, itm_a9079ac6cc09 open
- **A2**: the keep list lives in the repository, `.claude/pilot.json` `{ "keepPlugins": ["<name>" | "<name>@<market>"] }`, shared with whoever clones it. Trades per-user control. Rejected: a home store keyed by repository like `bypass.json`, which needs a CLI writer and one more slice.
  Verdict: stands — assumed: In the repo, itm_ada9b7d13ced open
- **A3**: with no file, the keep list is the plugins whose MCP tools the crew's agent definitions name (today `supabase`), so QA keeps its database tool. Trades about one plugin's tokens where it is installed. Rejected: an empty default, which silently removes tools the crew lists.
  Verdict: stands — assumed: Keep what the crew names, itm_7c00ae7bf835 open
- **A4**: #250's and #247's "revert if" conditions go into the run's ADR as revisit triggers with the usage-log query to run; no code. Rejected: a `pilot doctor` check (#249's "Later").
  Verdict: stands — assumed: In the ADR, itm_900b83cc6dfc open
- **A5**: QA runs on this machine with its real plugins: the Start's settings file, two Haiku `claude -p` calls (about $0.01, 2 min) and one live 2.5-minute wait. Trades portability: the 49.9k baseline is this machine's. Rejected: a scratch home with fixture plugins, which measures nothing real.

Questions (posted by main): A1 itm_a9079ac6cc09, A2 itm_ada9b7d13ced, A3 itm_7c00ae7bf835, A4 itm_900b83cc6dfc, A5 itm_f115d6b09f74.

Security frontier: the Start reads `~/.claude/settings.json`, `installed_plugins.json` and the repository's `.claude/settings.json`, `settings.local.json` and `.claude/pilot.json` (repository-controlled). Nothing at Start writes any of them; `installSettings` writes user settings only on install or a reach change, as today. Values read only ever become `false` or are omitted (L3); keys are shape-checked (L2), so `__proto__` and paths cannot enter. A keep list can only withhold a `false`.
  Verdict: stands — assumed: This machine, real settings, itm_f115d6b09f74 open

## 7. Out of scope

A `pilot doctor` regrowth check (#249 Later); co-pilot on Sonnet and usage thresholds (#250 Later); measuring the 40% share and spend savings (A4); a cross-repository ticket route (#245's aside); changing Claude Code's 180 s threshold.

## 8. Slices

Width 4; longest stem 2.

| Slice | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- |
| S1 A run session loads no other plugin | 1, 3 | `deck/run-env.mjs`, `deck/test/run-env-plugins.test.mjs` (new), `deck/test/start-session.test.mjs`, `docs/adr/NNNN-leaner-runs.md` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |
| S2 A repository keeps a plugin on in its runs | 2 | `deck/run-env.mjs`, `deck/test/run-env-plugins.test.mjs`, `docs/OPERATING.md`, `.claude/pilot.json` (new, this repo's own: empty list) | S1 (run-env.mjs `pluginsOff`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S2](slices/S2.md) |
| S3 Idle waits check in every 2.5 minutes | 5, 6, 9 | `rules/orchestration.md`, `agents/pilot-implementer.md`, `agents/pilot-evidence-runner.md`, `agents/pilot-opportunity-analyst.md`, `agents/pilot-problem-analyst.md`, `scripts/test/crew-wait.test.mjs` | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S3](slices/S3.md) |
| S4 A security-only slice runs on Sonnet | 4 | `skills/vertical-slicing/SKILL.md`, `scripts/check-slices.mjs`, `scripts/test/check-slices.test.mjs`, `docs/adr/0150-the-crews-model-is-chosen-per-role-and-per-slice.md` | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S4](slices/S4.md) |
| S5 Plans cite the probe behind each live fact | 7, 8 | `agents/pilot-architect.md` | – | `pilot:security-reviewer` | [S5](slices/S5.md) |

Walking skeleton: S1, the run settings read the real plugin files and a measured session shrinks.

red team: (1) S1 reading a home breaks `start-session.test.mjs:308,314`, which compare with the real home: S1 owns that file and passes the scratch home on both sides. (2) The `false` direction of the per-key merge is inferred: S1's behaviour 3 measures it before anything builds on it; if the measured call stays ~49.9k, S1 stops and reports. (3) S4 alone could leave `agents/pilot.md:259` contradicting the skill: re-read, it says "the slice's `Model:` line decides", still true. (4) S3 and gate-tooling S4 both edit `agents/pilot-implementer.md`: one line here, whichever lands second rebases. (5) S2 cannot add a second Start-time file read on the classifier path: `.claude/pilot.json` is read only in `pluginsOff`. (6) S5's file is 303 lines; one paragraph keeps any line bar.

## 9. Acceptance evidence

1. On this machine, `pilot start` writes `start-settings.json`; it names the 10 other installed plugins `false` and `supabase` absent, and `~/.claude/settings.json` is unchanged (spec 1, 2).
2. `claude -p --model haiku --settings <that file> --output-format json "reply ok"` reports ≤ 38k context tokens (3).
3. A repository with `.claude/pilot.json` keeping `vercel` gets no `vercel` key (2).
4. `pilot wait-for --file x --match y --timeout 2.5` exits 2 in < 180 s, in the foreground (6).
5. `grep` for the 2-minute wait form over `rules/` and `agents/` prints nothing; `install-rules --repair` on a scratch home puts 2.5 in the rules root (5, 9).
6. `check-slices` passes a slice with `Model: sonnet` and `pilot:security-reviewer` (4).
7. The architect definition's probe and unconfirmed-facts paragraph, read (7, 8).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1, 3 |
| S2 | planned | – | – | – | S1 | 2 |
| S3 | planned | – | – | – | – | 5, 6, 9 |
| S4 | planned | – | – | – | – | 4 |
| S5 | planned | – | – | – | – | 7, 8 |
| leaner-runs | planned | feat/leaner-runs | – | – | S1-S5 | 1-9 |
