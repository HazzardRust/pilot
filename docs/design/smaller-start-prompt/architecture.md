# smaller-start-prompt: a lean pilot start and a faster ticket tail

Ticket `itm_dc8b67e26cd8` (merged: `itm_b98a10613bb3`, `itm_ec04f8ca5516`, `itm_f6c7c8f5a7fa`, `itm_cf5590d39b6f`) ·
base `hazzardrust-pilot` (d4e27341, merged at cd510754) · ADR 0261

## Overview

- **What changes**: A new pilot session starts with far less fixed text. Step instructions are read when the step comes. Agent descriptions and the two shared rules files are trimmed, and a pin stops regrowth. After the last slice, the final review and testing start at once. The tester makes the review's fixes. CI no longer holds up each slice. One helper agent goes. The opportunity analyst also takes ideas, not only bugs.
- **Why**: "we need to not let pilot get bloated". Every session paid ~74k chars of our text up front. A ticket's tail took 65 of its 95 minutes.
- **What you'll notice**: Less usage at session start. Tickets reach the Gate 2 press sooner. Run records show gate times.
- **Can it be undone**: Yes, by a revert. Every change is prompt text, a test or a deck field. One agent definition (the fact sheet) is deleted.

## 1. Problem

"we need to not let pilot get bloated this is the stuff we need to look for." A fresh pilot's fixed prompt is ~120k
chars; ours is pilot.md, the two rules it is handed and its agent list. Merged on the user's press (`itm_2ed8762167a5`):
the tail after the last slice is serial (48.5% of full-path wall time), CI waits block each slice, the opportunity
analyst only fires after a bug, and linear agent hand-offs were never re-weighed.

## 2. Spec

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | (L14) Our fixed start text (pilot.md body + always-loaded rules + agent list) is ≤ 60,000 chars, from 74,400; the plan lands about 48,000. | `node scripts/measure-start.mjs` prints the three parts and the sum; after ≤ 60,000. |
| 2 | Text the pilot needs at one step only lives in a step skill it reads by path at that step; no skill listing grows. | pilot.md names each step skill at its step; `pilot-agents.test.mjs` plugin-root paths exist; each step skill has `disable-model-invocation: true`. |
| 3 | A ceiling per part stops regrowth. | `start-text.test.mjs` green; red on a tmp root whose pilot.md is padded by 1 char over the pin. |
| 4 | No workflow behaviour is lost. | Every test reading pilot.md reads it through `pilotProse`; `npm test` green with 0 tests deleted; each changed pin listed in its slice report with why. |
| 5 | practitioner: performance engineer: the start is measured from a real request, not files. | `measure-start --transcript <jsonl>` prints system, tools, rules, agent list, MCP, deferred from a fresh session's `api-request-shape`; QA's fresh `pilot start`: ours ≤ 60,000. |
| 6 | practitioner: prompt engineer: a fresh pilot taking a ticket into planning Reads the planning step skill before its first deck post. | QA's transcript: the Read precedes the first `deck_post`, 1 of 1 sessions. |
| 7 | The pilot's own tools drop PowerShell (A3, answered "Drop it"). | pilot.md `tools:` has no PowerShell; our tool list's share of transcript `tools` no larger than at the Gate 1 harness baseline, harness text growth not counted (Agent 4,482 to 5,027, Bash 4,468 to 4,671 since Gate 1). *Restated in QA, assumed by `itm_95c37db4252d` (was: transcript `tools` ≤ 18,500 chars, from 28,030; QA measured 19,067).* |
| 8 | (L12) The principles review and QA are spawned the moment the last slice is integrated, with no wait on its CI or on `pilot evidence`. | Gap from last integrate to fundamentalist spawn ≤ 5 min median over the next 3 full-path runs (24.3 today, from last slice end), from spec 10's times. |
| 9 | The review's kept findings go to QA, the branch's writer; no fix-round implementer is spawned; each QA fix gets one fresh reviewer. | No fix-round implementer in the next 3 full-path runs; `pilot-implementer.md` has no `## A fix brief`. |
| 10 | The run record keeps the Gate 1 press time, the gate2 post time and each agent's spawn and end. | `run.json` of the next run has all 3 fields `gate1At`, `gate2At`, `agents[]`; `pilot timings` prints the median Gate 1 → gate2 over run records. |
| 11 | Every linear agent hand-off is merged or kept with a stated reason; the merged ones are gone. | §3 hand-off table, 7 chains each with a reason; `agents/pilot-fact-sheet.md` deleted; step 7 runs 0 `pilot evidence` before the spawn. |
| 12 | A ticket reaches gate2 faster at no loss of caught defects. | Tail (last slice end → gate2 posted) median ≤ 40 min over the first 3 full-path runs, from 64.7 (36 runs, transcript method); every kept finding has a `fixed` row. |
| 13 | The opportunity analyst has named triggers: a `case:` (kept) and (L13) an idea proposed in chat, not a named change. | pilot.md, the analyst's definition and `opportunity-analysis` name both triggers and who spawns; a test reads each; the 7 borderline cases of `itm_cd9a9eab23b8` each pinned. |
| 14 | It would have fired in the user's Pylon conversation. | §3 maps the rule onto the file: fires at its line 36, latest 71; not at 174. |
| 15 | *assumed (A6)*: it fires at most once per chat thread and 3 times per 7 days. | A recount over the deck's past chat messages, command quoted, against the cap. |
| 16 | Its work shifts toward opportunity searching, keeping the problem-analysis core: an idea case needs no confirmed cause. | The skill's `## Scope` takes an idea case; one run on a scratch deck from an idea, its proposal read. |
| 17 | One skill, `pilot-ci`, says when CI runs, which steps wait on it and how its line is read; agents point at it. | The skill's table names each wait with file:line and blocking yes/no; grep: no agent restates its rules. |
| 18 | The CI rules are researched against the workflows and `pilot checks`. | The skill's `## Sources` cites all 4: `gate.yml`, `ci.yml`, `scripts/checks.mjs` and GitHub's draft PR event docs. |
| 19 | No CI runs on a draft PR into `feat/**`. | A test reads `ci.yml`: 0 jobs run on a draft; `gate.yml` already skips (`:28`). |
| 20 | A slice integrates without waiting on the previous slice's CI; a red check becomes a `Fixes:` slice. | `pilot-co-pilot.md` has no "integrate nothing more until"; co-pilot idle share on integrate+CI < 4% over the next 3 runs (12.5% today). |
| 21 | One blocking CI wait per landing: QA's before gate2. | grep: one `pilot checks <sha> --wait` on the gate2 sha (the lander's is gone). |

## 3. Findings

Start, from a real request (transcript `05f9ece5`, 2026-12-05, `api-request-shape` and attachments):

| Part | Chars | Ours |
| --- | --- | --- |
| system = pilot.md body (`--agent` replaces the harness prompt) | 43,810 | yes |
| tools, 11 loaded (PowerShell 9,711, Agent 4,482, Bash 4,468, Grep 3,250) | 28,030 | the `tools:` list |
| rules-root `orchestration.md` 8,517 + `vertical-execution.md` 5,458 | 13,975 | yes |
| agent list (descriptions 12,935, `Tools:` lists 3,513) | 16,569 | yes |
| CLAUDE.md 5,599; MCP instructions 11,582; deferred tools sent 2,844 | 20,025 | no |

No skill listing: the pilot has no Skill tool. Existing: `scripts/measure-prompt.mjs` (definition share, pin 12833
tokens), `scripts/measure-rules.mjs` (always-loaded pin 3500 tokens, `measure-rules.test.mjs:62`). pilot.md
sections: steps 1-3 10.6k, Yellow 5.2k, steps 4-5 2.5k (short path only), 7-9 5.5k, context-fills 2.0k, analyst 1.8k.
~40 test files read pilot.md: section pins on steps 1, 3, 7, 9, Yellow; the rest are whole-file bans.
`hooks/test/session-handoff.test.js:804` reads the context-fills section. Rules: ~62% restated in pilot.md or crew
definitions (pilot-only), 2.5k unique; `install.test.mjs:274` ledgers old rule bytes.

Tail: last slice → co-pilot `pilot checks --wait` (`pilot-co-pilot.md:45-48`, blocks further integrates) →
`pilot evidence` + `wait-for` (`pilot.md:466-474`) → fundamentalist, which spawns its own evidence runner
(`pilot-fundamentalist.md:166`) → fix-round implementer (`pilot.md:495-498`) → QA read-only until the tip
(`pilot-qa.md:19-23`). Run record fields `deck/runs.mjs:248`; no gate or agent time; gate1 press at
`deck/server-routes.mjs:255-264` (768/800 lines), gate2 post `deck/server-tools.mjs:342-346` (750/800).

CI: `gate.yml:28` skips drafts into `feat/**`; `ci.yml` (rune) has no types filter, runs on drafts. Blocking waits:
co-pilot per slice, short path `pilot.md:430`, QA before gate2 `pilot-qa.md:233`, lander `pilot-lander.md:39` on
the same sha as QA's. No skill states CI rules.

Analyst: spawned only on `case:` (`pilot.md:87`); its skill's Scope needs a confirmed cause
(`opportunity-analysis/SKILL.md:20-28`). The Pylon conversation (user's Downloads, read not copied) is ideation: an
idea at line 36, options asked at 71, widened at 159, a named change at 174. Recount source: deck `chat` items,
`messagesOf(item)` `from: 'user'` (`deck/items.mjs:430`), plus archive months (`deck/store-archive.mjs:183`).

Hand-offs (spec 11):

| Chain | Decision | Why |
| --- | --- | --- |
| implementer → fact-sheet | merged | Haiku sweep the implementer re-reads line by line anyway (`pilot-implementer.md:90`) |
| step 7 `pilot evidence` → fundamentalist → evidence runner | merged into the runner | two paths fill one table |
| fundamentalist → fix-round implementer → QA | merged into QA | spec 9 |
| pilot → architect, co-pilot, teacher, auditor | kept | background; the pilot stays free for the user |
| implementer/QA → language reviewer; → fundamentalist | kept | fresh context that is not the author |
| problem analyst → opportunity analyst | kept | the pilot checks the `case:` numbers between |
| gate2 press → lander | kept | after the gate, off the path to gate2 |

**Seams** (deepening pass):

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| `measure-start` (`scripts/measure-start.mjs`) | `startText({root}) -> {pilot, rules, agentList, total}`; `transcriptStart(jsonl) -> {system, tools, rules, agentList, mcp, deferred}` | measure-prompt's `split`, measure-rules' `always`, the agent-list render | local-substitutable |
| `pilot-prose` (`scripts/test/lib/pilot-prose.mjs`) | `pilotProse(root?) -> string`; `sectionOf(heading, root?) -> string` | ~40 tests' own `read('agents/pilot.md')` and heading regexes | in-process |
| `run-times` (`deck/run-times.mjs`) | `stampGate(record, kind, at) -> record`; `agentTimes(record, rows) -> record`; `medianGate(records) -> ms` | the times kept out of two capped facades | in-process |
| step skills (`skills/pilot-*/SKILL.md`) | heading kept verbatim; pilot.md line `Read ${CLAUDE_PLUGIN_ROOT}/skills/<name>/SKILL.md` at the trigger | five pilot.md sections | prose |

Deletion test: `pilot-prose` earns its place: without it every move edits every pin that reads the moved section.
`run-times` keeps `server-routes.mjs` and `server-tools.mjs` under 800. The fact sheet fails it and goes.

## 4. Ubiquitous language

- **Start text**: our fixed chars in a fresh pilot's first request: pilot.md body, always-loaded rules, agent list.
- **Step skill**: a `skills/pilot-<step>/SKILL.md` holding pilot.md text for one step, read by path at it, unlisted.
- **Start pin**: the ceiling per part of the start text, in `start-text.test.mjs`.
- **Idea case**: a chat message proposing something whose deliverable is not named; the analyst's second trigger.
- **Tail**: last slice end to gate2 posted.

## 5. Locked decisions

- **L1** Grilling depth: forks (user's answer on `itm_bfe35ef67cec`).
- **L2** Merge: b98a, ec04, f6c7, cf55 into this ticket, one run (user pressed "Merge these" on `itm_2ed8762167a5`).
- **L3** Rules trimmed to ≤ 9,000 chars by removing what pilot.md or a crew definition restates; unique law stays;
  the measure-rules pin follows (user: "Trim to <= 9k", `itm_c5f0f3e2852b`). Rejected: leave them.
- **L4** Step skills live in `skills/` with `disable-model-invocation: true` ("Description not in context", Claude
  Code skills docs) and keep their pilot.md headings. Rejected: files outside `skills/` (no precedent, the
  methodology-skills table already reads skills by path); listed skills (grow every crew listing).
- **L5** Tests read pilot text through `pilot-prose`, which spans pilot.md and the step skills, so whole-file bans
  cover moved text. Rejected: repointing each pin per move (40 files edited three times).
- **L6** First-turn and `## Ending a run` stay in pilot.md: reports-out-of-start S2 (4e89802a) pins them there.
- **L7** Agent descriptions keep routing text only (what, when, not-for), ≤ 350 chars per `pilot-*` agent.
- **L8** The fact sheet is deleted; the evidence runner is the one evidence path; the lander and the analysts' split
  are kept (§3 table). Rejected: lander only on conflict (adds pilot.md text for prune and report).
- **L9** Gate times are stamped by the deck; agent times are sent by the spawner as `deck_status` `agents` rows.
  Rejected: recovering them from transcripts (not in the record, not portable).
- **L10** Off the context-guard files (`hooks/context-size-guard.js`, `hooks/context-usage-statusline.js`,
  `deck/chain.mjs`); their fix landed at 7c05110c and this run does not touch them.
- **L11** `--strict-mcp-config` on the Start is out (§7); it would cut 11.6k of the user's connectors.
- **L12** Review and QA start at the last integrate, not the last push (spec 8; user: "At the last integrate",
  `itm_58adc6552d44`). Rejected: a trial merge at push, a tree that is not the signed branch.
- **L13** Idea trigger: an unnamed deliverable fires, a named change does not, a borderline gets one "Explore
  options first?" line (spec 13; user: "Unnamed deliverable rule", `itm_d3a8c56e2cce`). Rejected: asking every time.
  Its borderline cases are A9.
- **L14** Start-text target ≤ 60,000 chars (spec 1, 5; user pressed "60k chars (-19%)" on `itm_5059ba6cfdda` over the
  pilot's 48k pushback). Rejected: 48k, 40k.
- **L15** QA environment: a scratch repo, a fresh `pilot start` from the feature worktree's plugin, the start size read
  from that session's real request transcript; no live deck (user: "Scratch repo, fresh pilot start", `itm_d1f52415ef62`).

## 6. Assumed decisions

- **A3** PowerShell off the pilot's tools (spec 7). Tradeoff: a Windows-only command runs as `powershell -c` in
  Bash. Rejected: keep it, 9.7k per session. Posted `itm_bde1a31cf8a4`; user answered "Drop it" (the default).
  Verdict: stands — answered Drop it on its thread; no queued ticket needs PowerShell on the pilot
- **A6** Cap 1 per chat thread, 3 per 7 days (spec 15). Rejected: per-thread only; 1 per day. Posted
  `itm_7ba464b7b929`; user answered "1 per thread, 3 per week" (the default).
  Verdict: stands — answered at the default on its thread; revisable from the first week's recount
- **A7** QA's fix limit (150 lines or a third file) holds for review findings; past it the co-pilot adds a slice
  (spec 9). Rejected: an implementer for big ones (keeps the hop spec 9 removes).
  Verdict: stands — no queued ticket changes QA's fix limit
- **A8** All five step moves stay (ticket line 2), landing ~48k; each start pin sits at its part's measured size
  after S4-S6 plus 3% (S7), so regrowth past ~1.5k goes red. Tradeoff: ~40 pins repointed and more moved text.
  Rejected: move only what 60k needs and pin at 60k (12k more per session, 60k of regrowth room). Posted
  `itm_c01b0a31514f`; user answered "Move all, pin at measured +3%" (the default).
  Verdict: stands — the user pressed Move all, pin at measured +3% on itm_c01b0a31514f
- **A9** The 7 borderline asks in `itm_cd9a9eab23b8` take the verdicts posted there (fires 1, 2, 7; asks 3; ticket
  4, 5, 6); each is a test case in S13. Tradeoff: a "#4" ask with a wide-open how skips the analyst. Rejected:
  asking on every idea-shaped message (L13). User answered "Verdicts right" (the default).

red team: walked S1 against `hooks/test/session-handoff.test.js` (CommonJS: it cannot import the ESM helper
synchronously, so S1 reads the step skill path directly there); S3 against `pilot-agents.test.mjs:913-929` (passes
only via S2's `sectionOf`, so S3 comes after S2); S8 against the 800-line facades bar (logic in `run-times`, ≤ 3
lines per call site); S6 against `install.test.mjs:274` (old bytes stay in the ledger; the new hash is added);
S7's pins against S13's added trigger text (S13 comes after S7; its trigger text goes in `pilot-problems`, leaving pilot.md one pointer line inside A8's 3%);
on resume, the merged base against L6 and L10 (pilot.md moved 15 lines, both still hold) and check-slices (green);
S11 and S12 each half-build QA's writer role, so S12 comes after S11 on `pilot-qa.md`; new skills against
`check-provenance` (header copied from `teaching-a-decision`, `origin: hazzard`).
  Verdict: stands — the user pressed Verdicts right on itm_cd9a9eab23b8

## 7. Out of scope

- The harness prompt, CLAUDE.md, MCP instructions and deferred tools; `--strict-mcp-config` (L11): its own ticket.
- The context guard's arithmetic (`itm_9f98da79a1c8`, L10).
- Dropping per-slice reviewers (ec04 line 1, removed by the user).
- `scripts/evidence.mjs` itself: step 7 stops calling it; deleting the command is a later tidy.

## 8. Slices

Width 4; longest stem 7

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | The start text is measured, pinned, and one step reads from a skill | 1, 2, 3, 4 | `scripts/measure-start.mjs` (new), `scripts/test/start-text.test.mjs` (new), `scripts/test/lib/pilot-prose.mjs` (new), `skills/pilot-context-full/SKILL.md` (new), `agents/pilot.md`, `hooks/test/session-handoff.test.js`, `scripts/test/pilot-rules.test.mjs` | – | typescript, security | [S1](slices/S1.md) |
| S2 | Every pilot pin reads through pilot-prose | 4 | the ~38 test files reading pilot.md (S2 lists them) | S1 (`pilot-prose`) | typescript | [S2](slices/S2.md) |
| S3 | Planning is read when a ticket is planned | 2, 4, 6 | `agents/pilot.md`, `skills/pilot-planning/SKILL.md` (new) | S2 (the pins), S1 (`agents/pilot.md`) | security | [S3](slices/S3.md) |
| S4 | Building, concluding and problems are read at their step | 2, 4, 7 | `agents/pilot.md`, `skills/pilot-slices/SKILL.md` (new), `skills/pilot-concluding/SKILL.md` (new), `skills/pilot-problems/SKILL.md` (new) | S3 (`agents/pilot.md`) | security | [S4](slices/S4.md) |
| S5 | Agent descriptions carry routing text only | 1, 4 | `agents/pilot-*.md` frontmatter `description:` (13 files) | S2 (description pins) | security | [S5](slices/S5.md) |
| S6 | The always-loaded rules keep only their own law | 1, 4 | `rules/orchestration.md`, `rules/vertical-execution.md`, `scripts/test/measure-rules.test.mjs`, the rules ledger | – | security | [S6](slices/S6.md) |
| S7 | The start pins sit at the target and a real session is measured | 1, 3, 5 | `scripts/measure-start.mjs`, `scripts/test/start-text.test.mjs`, `scripts/test/measure-prompt.test.mjs` | S4, S5, S6 (the measured parts), S1 (`measure-start`) | typescript | [S7](slices/S7.md) |
| S8 | The run record keeps gate and agent times | 10 | `deck/run-times.mjs` (new), `deck/runs.mjs`, `deck/server-routes.mjs`, `deck/server-tools.mjs`, `deck/tools.mjs`, `scripts/timings.mjs` (new), `bin/pilot.mjs`, `deck/test/run-times.test.mjs` (new) | – | typescript, security | [S8](slices/S8.md) |
| S9 | CI has one skill and blocks once per landing | 17, 18, 20, 21 | `skills/pilot-ci/SKILL.md` (new), `agents/pilot-co-pilot.md`, `agents/pilot-lander.md`, `agents/pilot-qa.md`, `skills/pilot-slices/SKILL.md`, `scripts/test/ci-gate-wording.test.mjs` | S4 (`pilot-slices`), S5 (agent files) | security | [S9](slices/S9.md) |
| S10 | No CI on a draft PR into a feature branch | 19 | `.github/workflows/ci.yml`, `scripts/test/gate-workflow.test.mjs` | – | security | [S10](slices/S10.md) |
| S11 | Review and QA start at the last integrate | 8, 10, 11 | `skills/pilot-concluding/SKILL.md`, `agents/pilot-co-pilot.md`, `agents/pilot-fundamentalist.md`, `agents/pilot-qa.md`, `scripts/test/pilot-agents.test.mjs` | S9 (`pilot-co-pilot.md`, `pilot-qa.md`), S8 (`agents` rows) | security | [S11](slices/S11.md) |
| S12 | QA makes the review's fixes | 9, 11, 12 | `agents/pilot-qa.md`, `agents/pilot-implementer.md`, `agents/pilot-co-pilot.md`, `skills/pilot-concluding/SKILL.md`, `scripts/test/pilot-agents.test.mjs`, `scripts/test/suite-at-landing-wording.test.mjs` | S11 (QA's writer role) | security | [S12](slices/S12.md) |
| S13 | The opportunity analyst also takes ideas | 13, 14, 15, 16 | `agents/pilot.md`, `skills/pilot-problems/SKILL.md`, `agents/pilot-opportunity-analyst.md`, `skills/opportunity-analysis/SKILL.md`, `scripts/test/idea-trigger.test.mjs` (new) | S4 (`pilot.md`, `pilot-problems`), S5 (analyst file), S7 (start pins) | security | [S13](slices/S13.md) |
| S14 | The implementer reads its own slice; the fact sheet is gone | 11, 12 | `agents/pilot-fact-sheet.md` (deleted), `agents/pilot-implementer.md`, `agents/pilot.md`, `agents/pilot-co-pilot.md`, `scripts/test/measure-prompt.test.mjs`, `scripts/test/pilot-agents.test.mjs`, `docs/adr/0261-smaller-start-prompt.md` (new) | S12 (implementer, co-pilot), S13 (`agents/pilot.md`) | security | [S14](slices/S14.md) |

S1 is the walking skeleton: measure → pin → one section moved → the pins still read it. Ready-set order follows the
user's priority: S1-S7 (start text) first, then S8-S14.

## 9. Acceptance evidence

In a scratch repo with a fresh `pilot start` from the feature worktree's plugin, no live deck (L15):

1. `node scripts/measure-start.mjs`: three parts and a sum ≤ 60,000, about 48,000 expected (1); `npm test` green (3, 4).
2. `measure-start --transcript` on that session's transcript: ours ≤ 60,000, tools ≤ 18,500 (5, 7).
3. Take a ticket into planning: the transcript Reads `pilot-planning` before its first post (2, 6).
4. A 3-slice scratch run: review and QA spawn ≤ 5 min after the last integrate, no fix-round implementer, QA's fix
   reviewed once, one blocking CI wait (8, 9, 20, 21); `run.json` has `gate1At`, `gate2At`, `agents`;
   `pilot timings` prints a median (10, 12).
5. Post "can we have something like X?" in chat: the analyst spawns; "add RLS to table T" does not; the recount
   prints against the cap (13-16).
6. Read: §3's hand-off table and the Pylon mapping; `pilot-ci` cites its sources; `ci.yml` skips drafts (11, 14,
   17-19).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | `slice/smaller-start-prompt-s1` | – | – | – | 1, 2, 3, 4 |
| S2 | planned | `slice/smaller-start-prompt-s2` | – | – | S1 | 4 |
| S3 | planned | `slice/smaller-start-prompt-s3` | – | – | S1, S2 | 2, 4, 6 |
| S4 | planned | `slice/smaller-start-prompt-s4` | – | – | S3 | 2, 4, 7 |
| S5 | planned | `slice/smaller-start-prompt-s5` | – | – | S2 | 1, 4 |
| S6 | planned | `slice/smaller-start-prompt-s6` | – | – | – | 1, 4 |
| S7 | planned | `slice/smaller-start-prompt-s7` | – | – | S1, S4, S5, S6 | 1, 3, 5 |
| S8 | planned | `slice/smaller-start-prompt-s8` | – | – | – | 10 |
| S9 | planned | `slice/smaller-start-prompt-s9` | – | – | S4, S5 | 17, 18, 20, 21 |
| S10 | planned | `slice/smaller-start-prompt-s10` | – | – | – | 19 |
| S11 | planned | `slice/smaller-start-prompt-s11` | – | – | S8, S9 | 8, 10, 11 |
| S12 | planned | `slice/smaller-start-prompt-s12` | – | – | S11 | 9, 11, 12 |
| S13 | planned | `slice/smaller-start-prompt-s13` | – | – | S4, S5, S7 | 13, 14, 15, 16 |
| S14 | planned | `slice/smaller-start-prompt-s14` | – | – | S12, S13 | 11, 12 |
| smaller-start-prompt | planned | `feat/smaller-start-prompt` | – | – | S1-S14 | 1-21 |

