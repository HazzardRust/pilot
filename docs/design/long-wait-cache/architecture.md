# long-wait-cache: crew agents that wait long get a 1-hour prompt cache

Ticket `itm_3ae4d030158b` · base `hazzardrust-pilot` (e43b9d72) · ADR 0283 (`docs/adr/0283-long-wait-cache.md`)

## Overview

- **What changes**: the three helper agents that wait longest (the ones that test a finished feature, plan it, and direct its build) ask Claude Code for a 1-hour prompt cache in their own agent files. Every other agent keeps the 5-minute default.
- **Why**: a helper agent's cache lasts 5 minutes. These three park on waits of up to 55 minutes, so each wake re-writes the whole context. Over Nov-Dec, re-reading it instead would have cut the directing agent's spend about 11%, the testing agent's 7% and the planning agent's 2%. The same switch on the agents that write or review code would have cost 4-45% more.
- **What you'll notice**: nothing on screen. After release, the call log shows 1-hour cache writes for those three agents, and reads where they used to re-write.
- **Can it be undone**: two-way door. Delete three frontmatter lines per file.

## 1. Problem

The main session gets a 1-hour prompt cache on the subscription, and crew subagents get 5 minutes. An agent that waits past 5 minutes
pays to write its whole context again on its next call. The user wants that stopped where it saves usage, and left alone where a 1-hour write (2x input, against 1.25x) costs more than it saves.

## 2. Spec

Lines 1, 2, 4-8 accepted by the pilot. Line 3 accepted as a pre-landing probe plus an after-release check. The real agent files are proven only after release, because the installed plugin is the cache copy (0.9.19), not this branch.

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | Today's subagent cache lifetime is measured on this machine. | `ttl-sum.mjs` over calls-2026-11/12: `1h writes` 0.00M for every subagent type (§3 table). The pilot's live probe (§3), control agent with no key: 3335 tokens 5m, 0 1h. |
| 2 | QA, the architect and the co-pilot ask for a 1-hour cache in their own files. | Test over `agents/*.md`: `experimental.cacheTtl: 1h` in exactly those 3, red before, green after. |
| 3 | Such an agent waking from a wait past 5 minutes reads its cache. | Pre-landing, **shown** (§3 probe): with the key, the first call wrote 5489 tokens 1h and 0 5m. After a 330 s wait it read 5489 tokens, 100% of the prior write, against a bar of ≥ 90%. After release, with no human: `ttl-sum.mjs` over the release month shows `1h writes` > 0 for qa, architect and co-pilot. |
| 4 | No user setting or environment variable is written. | Diff stat: only `agents/`, `scripts/test/`, `docs/`; 0 `settings*.json`, 0 `CACHE_TTL` strings. |
| 5 | The context guard stays size-based. | 0 lines changed under `hooks/`. |
| 6 | Implementers, and every agent but the 3, stay on the 5-minute cache. | The same test: the key is absent from the other 25 `agents/*.md`. |
| 7 | The co-pilot is decided by the probe and the sum: 1 hour. | §3 sum: co-pilot -11% of its spend at 1h (L3). |
| 8 | practitioner: FinOps analyst, recomputing from the raw meter. The sum is re-runnable from the call log in one command. | `node docs/design/long-wait-cache/ttl-sum.mjs …` reproduces §3's deltas within 1 point. |

Line 3 cannot mean a live check of the QA, architect or co-pilot files before landing. A plugin agent loads from the installed cache copy, so the probe runs a scratch plugin carrying the same key through `--plugin-dir`.

## 3. Findings

- `agents/*.md`: 26 files. Frontmatter is `name`, `description`, `model`, `tools`, optional `skills`, `permissionMode`, `color`. No `experimental` key or cache setting anywhere in agents, hooks, deck or scripts (grep `cacheTtl|PROMPT_CACHE_TTL`: 0 hits).
- No repository code reads agent frontmatter keys beyond tests (`scripts/test/lib/area-file.mjs` `frontmatterOf`, `fieldOf`). A nested map breaks no reader.
- `deck/call-log.mjs:125` writes `cacheWrite5m`/`cacheWrite1h` from `usage.cache_creation.ephemeral_{5m,1h}_input_tokens` into `~/.claude/pilot/calls/calls-YYYY-MM.jsonl`, per call, with `agentType`, `agentId`, `subagent`, `ts`, `model`. This is the meter the sum and spec 1/3 read.
- `deck/prices.json`: every model has the same ratios: 5m write 1.25x, 1h write 2x, read 0.1x of input (`claude-fable-5` lists read 1/10 too).
- `deck/tools.mjs:94` `MAX_WAIT_MS = 55 min`: the crew's wait length, tuned to the hour.
- Docs (code.claude.com prompt-caching and sub-agents, read 2026-12-13): subagents get 5m even on a subscription. `experimental.cacheTtl` (`5m`|`1h`) is read only from subagent files, v2.1.248+ (installed 2.1.346), and ranks below the env var and the `subagentPromptCacheTtl` setting. `1h` is ignored while the subscription draws usage credits. The plugin-subagent ignore list names `hooks`, `mcpServers`, `permissionMode`, not `experimental`. "If you leave a long conversation idle while it is on the one-hour TTL, Claude Code can compact it" (A5).
- **Probe** (pilot, 2026-12-13, Claude Code 2.1.346, subscription; the key **takes** on a plugin subagent). In a scratch dir, plugin `ttlprobe` holds `agents/probe.md` and `agents/control.md`, both `model: haiku`, `tools: Bash`, and probe alone adds block-form `experimental:\n  cacheTtl: 1h`. The command is
  `claude -p "Spawn the ttlprobe:<agent> agent with the prompt 'go', wait for it in the foreground, and relay its reply. Do nothing else." --plugin-dir <dir> --model haiku --output-format stream-json --verbose --allowedTools "Agent,<Agent's legacy alias>,Bash(node:*)"`.
  Rows are the subagent's `usage.cache_creation` from the stream:

| agent | call | ephemeral_5m | ephemeral_1h | cache_read | gap before |
| --- | --- | --- | --- | --- | --- |
| probe (key) | 1: Bash `node -e "setTimeout(()=>{},330000)"` | 0 | 5489 | 0 | – |
| probe (key) | 2: after the wait | 0 | 3621 | 5489 (100% of call 1's write) | ~330 s |
| control (no key) | 1 | 3335 | 0 | 2092 | – |

  The main session wrote 1h only in both runs. Neither stream had a compaction entry. The probe did not cover a 50-min park (A5 stays a Miss), `gapMs` in the call log, or a gap past 60 min.
- **Sum** (Nov+Dec log, per agentId; counterfactual = all writes at 2x, and after a 5-60 min gap only the part past the previous call's prefix is re-written; % of the agent's whole spend):

| agent | agents | gaps 5-60m | rewrite avoided Mtok | delta cache | delta of agent total |
| --- | --- | --- | --- | --- | --- |
| pilot-co-pilot | 185 | 424 | 47.3 | -12% | -11% |
| pilot-qa | 142 | 240 | 29.8 | -8% | -7% |
| pilot-architect | 134 | 127 | 16.6 | -2% | -2% |
| pilot-auditor | 3 | 9 | 1.1 | -31% | -26% |
| pilot-implementer | 775 | 318 | 35.0 | +5% | +4% |
| pilot-lander | 132 | 58 | 2.8 | +7% | +6% |
| pilot-problem-analyst | 32 | 1 | 0.2 | +9% | +8% |
| pilot-opportunity-analyst | 8 | 0 | 0 | +16% | +12% |
| pilot-fundamentalist | 73 | 10 | 1.0 | +18% | +14% |
| reviewers (ts, security, rust, react, db) | 1357 | 20 | 0.7 | +44-47% | +30-35% |

The pilot's planning figures (QA -20%, architect -12%, co-pilot break-even) counted each post-gap re-write whole. The previous call's prefix is the most a 1-hour cache could have kept, so the savings are thinner. The signs hold for QA and the architect, and the co-pilot becomes the largest saver. pilot-teacher has no logged calls.

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| agent definition (`agents/<name>.md` frontmatter) | `experimental.cacheTtl: 1h` read by Claude Code at spawn; `frontmatterOf(source)` in tests | nothing: one key per file | true external (Claude Code), not substitutable in a test: the test pins the file, the probe pins the runtime |
| ttl-sum (`docs/design/long-wait-cache/ttl-sum.mjs`, new) | CLI: call logs + prices → one table | gap grouping, counterfactual, pricing | in-process |

Deletion test: neither seam has a pass-through to fold. A shared "long waiter" list in code was rejected. The key lives where Claude Code reads it, and a second list would be a hypothetical seam with one adapter. No fold slice.

## 4. Ubiquitous language

- **long waiter**: an agent whose definition carries `experimental.cacheTtl: 1h` (QA, architect, co-pilot).
- **gap**: the time between two consecutive calls of one agentId. A 5-60 min gap is one a 1-hour cache bridges and a 5-minute one does not.
- **re-write**: cache-write tokens on the call after a gap, for a prefix that was cached before the gap.
- **the sum**: `ttl-sum.mjs`'s counterfactual, per agent type: today against every write on the hour.

None is lasting. Nothing goes to `GLOSSARY.md`.

## 5. Locked decisions

- **L1** The lifetime is set per agent in its own file (`experimental.cacheTtl: 1h`, block form). The user locked this (itm_31f2b2875856). Rejected: `subagentPromptCacheTtl` / `CLAUDE_CODE_SUBAGENT_PROMPT_CACHE_TTL`, which puts every subagent on the hour. The sum prices that at +4% for implementers and +30-35% for reviewers, and it writes a user setting.
- **L2** QA and the architect get the hour, and implementers stay on 5m (user, itm_31f2b2875856).
- **L3** The co-pilot gets the hour. The sum gives -11% of its spend over 185 runs, the largest saving, and the user locked "co-pilot by probe". The pilot's earlier break-even counted re-writes whole. Rejected: shorter waits so it never passes 5 min. That multiplies wake calls 11x on a 55-min design (`deck/tools.mjs:94`), and leaner-runs already owns the wait lengths.
- **L4** The context guard stays size-based. No hook, setting or install change ships (spec 4, 5).
- **L5** The sum's rule is that only the previous call's prefix can be saved by a longer cache. Rejected: counting the whole post-gap write as saved, which overstated QA's and the architect's savings about 3x and 6x.
- **L6** Grilling depth is the default, forks (itm_1b92f08d0320). The user did not answer; the deck's timer closed it on the default, so it is assumed, not the user's press. Rejected: a full walk of the tree with the user.
- **L7** QA environment is this Windows machine (itm_4d821cc78261, closed on the deck's timer default "This machine, probe + sum after release", so it is assumed, not a press). Before landing, the proof is the scratch-plugin probe (§3) plus S1's agents test. The real QA, architect and co-pilot files are proven by `ttl-sum.mjs` on the call log after the next released run (spec 3). A 50-minute park is not timed (A5). Rejected: timing a 50-minute park before landing.

## 6. Assumed decisions

- **A1** *assumed*, posted itm_15419dde1169, reposted itm_4034ce72a74e with the 5m default. The auditor stays on 5m. The pilot changed the default from 1h: 3 runs is no evidence, and the minimal set is the three agents with data. Tradeoff: if the -26% is real, a rare agent overpays by a few dollars a month. Rejected: auditor on 1h.
  Verdict: stands — assumed: auditor stays 5m, itm_4034ce72a74e open; itm_15419dde1169's timer close on its stale default "Auditor 1h" is no answer and is not followed
- **A2** *assumed*, posted itm_ae805b768336. The problem analyst, opportunity analyst, lander, fundamentalist and teacher stay on 5m. Their sums run +6% to +14%, and the teacher has no data. Tradeoff: their occasional long wait still re-writes. Rejected: the hour for all the ticket's original long waiters.
  Verdict: stands — assumed: they stay 5m, itm_ae805b768336 closed on the timer default, not a press
- **A3** *assumed*, thread itm_5d4d10e3078b withdrawn. If the probe shows the key is ignored for plugin subagents, the run stops and the pilot takes "setting/env route vs nothing" to the user. Tradeoff: none ships until they answer. Rejected: falling back to the setting silently. Moot: the §3 probe shows the key takes on a plugin subagent.
  Verdict: stands — moot: the pilot's probe showed the key takes for a plugin agent (1h write 5489, 5m 0)
- **A4** *assumed*, thread itm_934c5f185356 closed as a record. The sum weighs plan usage at API price ratios (1.25x/2x/0.1x), and the docs give no plan-usage rate for 1h writes. Tradeoff: the architect's -2% is thin and could flip if plan accounting weighs 1h writes harder. Rejected: a per-agent plan-usage A/B, which is not observable.
  Verdict: stands — no rate for 1-hour writes against plan limits is published; the sum is re-runnable (S2) if one appears
- **A5** *assumed*, no question (pilot). Idle compaction, which the docs say can hit a long idle conversation on the 1h TTL, is taken not to hit a subagent parked inside a running background wait. Tradeoff: if it does, the agent loses detail mid-run. The probe watches for a compaction entry, and a Misses line names it. Rejected: setting `idleCompaction: false`, a user setting.
  Verdict: stands — the 5.5-min probe showed no compaction; a 50-minute park is unobserved and recorded as a Miss, itm_4d821cc78261 open offers timing it

## 7. Out of scope

Wait lengths (leaner-runs), the context guard's thresholds, the main session's TTL, every agent but the three, `idleCompaction`,
and a post-release report beyond spec 3's ttl-sum re-run.

## 8. Slices

Width 2; longest stem 1. S1 and S2 share no file or seam.
File overlaps elsewhere: `agents/pilot-architect.md` is edited in its body by leaner-runs (`feat/leaner-runs`, lines 63-90), and `agents/pilot-co-pilot.md` by code-review-overhaul (signed, queued). S1 edits frontmatter lines 1-8 only, so the hunks do not meet. Whichever lands second merges cleanly.

| Slice | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- |
| S1 The long waiters ask for the 1-hour cache | 2, 4, 5, 6, 7 | `agents/pilot-qa.md`, `agents/pilot-architect.md`, `agents/pilot-co-pilot.md`, `scripts/test/long-wait-cache.test.mjs` (new), `docs/adr/0283-long-wait-cache.md` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |
| S2 One command re-runs the cache sum | 1, 3, 8 | `docs/design/long-wait-cache/ttl-sum.mjs` (new) | – | `pilot:typescript-reviewer` | [S2](slices/S2.md) |

red team: I attacked four things. (1) S1 behaviour 1 against the real frontmatter. `frontmatterOf` returns raw lines (`measure-prompt.mjs` `split`), so a nested `experimental:` map needs the test to read the indented child. `fieldOf` alone would return `''` and pass vacuously. S1 behaviour 2 now pins the indentation. (2) The key could be honoured on a project agent and ignored on a plugin agent. The probe uses a plugin (`--plugin-dir`), not `.claude/agents/`, and A3 covers a miss. (3) Merge with leaner-runs: its architect hunk starts at line 63, S1's ends by line 9, so no conflict. (4) S2's bar is drift-prone as the log grows. It is cut at a timestamp and given a 1-point tolerance.

## 9. Acceptance evidence

1. The probe table in §3: without the key 5m only, and with it 1h on the first call and a 100% cache read after a 5.5-minute wait.
2. `node --test scripts/test/long-wait-cache.test.mjs`: red on the base, green on the feature.
3. `git diff --stat` of the feature: no hook, setting or env line.
4. `ttl-sum.mjs` reproduces §3's deltas, and `1h writes` is 0 for every subagent today.
5. After release: `ttl-sum.mjs` shows `1h writes` > 0 for qa, architect and co-pilot, and 0 for implementer.

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 2, 4, 5, 6, 7 |
| S2 | planned | – | – | – | – | 1, 3, 8 |
| long-wait-cache | planned | feat/long-wait-cache | – | – | S1, S2 | 1-8 |
