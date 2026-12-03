# author-passthrough: deck calls stop voiding their neighbours' auto-mode review

## Overview

- **What changes**: A message to the deck no longer has its input rewritten when it already says truthfully who wrote it. Each agent now states its own name on every deck call, and the check still replaces any name that is not its own.
- **Why**: Calls placed after a deck message in the same step were refused without review: 158 of 303 (52%) from 2026-12-01 to 2026-12-03 10:47 UTC by the committed measure, the baseline the 1% bar is read against (the analyst's overnight count was 117 of 906). Work was skipped and runs stalled until morning.
- **What you'll notice**: Far fewer "gave no verdict" refusals in an unattended run. A new command counts them over a night of transcripts.
- **Can it be undone**: Two-way door. A revert brings back the rewrite on every call. Nothing stored changes shape.

## 1. Problem

`hooks/deck-author.js:40` answers every `deck_*` call with `updatedInput: { ...input, author }`. Claude Code then voids the auto-mode review of every classified call issued after it in the same response ("gave no verdict … another call in this response was changed after auto mode reviewed it"). Overnight 117 of 906 such calls were voided, 0 of 229 placed before the deck call, 0 of 1193 batches with no deck call; two voids became blocking items and one ticket yielded for 20 minutes (analysis itm_d14e9f571444, experiment confirmed on Claude Code 2.1.334).

## 2. Spec

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | `hooks/deck-author.js` prints nothing when `tool_input.author` equals the payload's `agent_type` (`""` when there is none; an absent author read as `""`). Any other author (another agent's literal, a non-string, `""` from a subagent) is overwritten with `agent_type`, as ADR 0027 requires. | Hook test, red before, green after: match → stdout empty; rows for mismatch, absent author with agent_type set, `pilot-qa` claiming `pilot:pilot`, main claiming `pilot:pilot-qa`, author `5` → `updatedInput` carrying `agent_type`. *practitioner: security reviewer — a trust boundary is proved by its forgery rows* | 0 bytes on match; 5 forgery rows overwritten |
| 1b | *(implied, found)* An author that passes through absent reaches the daemon as `""`, not `undefined`, so a no-agent main session reads exactly as today (byline, question shape, blocked shape, `resolvedBy`). HTTP calls from hooks stay unstamped (`undefined`, A8 of thread-ownership). | Client test: `deckToolHandler` with no `author` forwards `author: ""`; with one, forwards it unchanged; `waitForReply` from the CLI untouched | 2 rows; 1 unchanged CLI path |
| 2 | Every `agents/*.md` granting a `deck_*` tool (9: `pilot`, `pilot-architect`, `-auditor`, `-co-pilot`, `-explorer`, `-lander`, `-problem-analyst`, `-qa`, `-teacher`) tells the agent to pass `author: "pilot:<its frontmatter name>"` on every deck call; the tool schema's `author` description says the same. | Test lists the definitions by their frontmatter `tools:` and checks each names its literal; fails on a planted definition that lacks it | 9 of 9; 1 planted failure |
| 3 | A classified call after a matching-author deck call in one response is reviewed, not voided. | QA: scratch `claude -p --permission-mode auto` in a temp dir with the plugin on a scratch deck (`PILOT_DECK_DIR` temp, own port, never 4321): arm A, a `deck_*` call with the matching author then a Bash write, in one response → the write runs; arm B, author `"x"` → "gave no verdict". Run once, output in the PR. *practitioner: the analyst's red/green pair, rerun on the fix* | arm A 0 "gave no verdict", file written; arm B 1 |
| 4 | The overnight no-verdict rate after a deck call falls to at most 1%, by one committed measure. | `node scripts/voided-after-deck.mjs <projects dir> --since <iso> [--until <iso>]` prints after/before counts; fixture test; QA records the pre-fix number over 2026-12-01..landing; the after number is read the morning after landing (A3). *practitioner: an SRE trusts a rate only from a committed query* | ≤ 1% voided after a deck call, one night |

## 3. Findings

- `hooks/deck-author.js:33-43` `stampAuthor(payload)`: pure; always returns `updatedInput`. Unchanged since 18a5d2f0. Registered on `^mcp__plugin_pilot_deck__deck_(post|reply|resolve|read|wait|ticket|status)$` (`hooks/hooks.json:64`).
- `hooks/test/deck-author.test.js:43-46` expects a no-agent, no-author call stamped `""`; that row flips to "prints nothing" (spec 1).
- `docs/adr/0027-a-message-author-is-stamped-by-the-hook.md`: "always", so a claimed author never survives. Passthrough on equality keeps the invariant: the stored value is still `agent_type`.
- `deck/run-env.mjs:54,88`: `pilot start` runs `claude --agent pilot:pilot`, so the main pilot's `agent_type` is `pilot:pilot`. A plain `/pilot:pilot` session carries none; it passes `pilot:pilot`, is rewritten to `""`, as today.
- `deck/items.mjs:363-368` `authorKind`: `undefined` → `other`; `""` → `pilot`. `undefined` and `""` diverge in `deck/store-core.mjs:574`, `deck/question-shape.mjs:29`, `deck/blocked-shape.mjs:39`, `deck/store-items.mjs:138,578` (spec 1b).
- `deck/client.mjs:551-558` `deckToolHandler` is the one MCP entry; `callDeckTool` (:485) and `waitForReply` (:367) also serve `bin/pilot.mjs:660` (`pilot wait`), which must stay unchanged.
- `deck/tools.mjs:131` `AUTHOR = { type: 'string', description: 'set by the plugin' }`, on every deck tool; its JSON counts in every pinned share.
- Pins: pilot `scripts/test/measure-prompt.test.mjs:226` (12470), explorer `:244` (2513.25), architect `:275` (10827), QA `scripts/test/qa-preview.test.mjs:86` (5314). History-line format checked by `scripts/test/cd-shape-wording.test.mjs:26-48`, `landing-wording.test.mjs:31`, `report-record-wording.test.mjs:25`.
- `scripts/measure-prompt.mjs:34,41` export `split` and `listOf` (frontmatter); the literal test reuses them.
- Transcripts: `~/.claude/projects/<dir>/*.jsonl`; the analyst's `batch.js`/`order.js` were deleted, so spec 4's measure does not exist yet.

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Author stamp (`hooks/deck-author.js`) | `stampAuthor(payload) → HookOutput \| null` | the equality passthrough, beside the overwrite | in-process (pure) |
| MCP entry (`deck/client.mjs`) | `deckToolHandler(request, extra, pollMs)` | the absent-author default; `callDeckTool` unchanged for the CLI | in-process |
| Author literal (`agents/*.md` frontmatter + body) | `listOf(front, 'tools')`, `split(text)` from `scripts/measure-prompt.mjs` | nothing new: the test reads the definitions through the existing helpers | local-substitutable (files) |
| Voided measure (`scripts/voided-after-deck.mjs`, new) | `countVoided(lines: string[]) → { after: {n, nv}, before: {n, nv} }`; CLI above | grouping tool_use by message id, ordering, matching the void text | local-substitutable (fixture JSONL) |

Deletion test: `stampAuthor` deleted puts the trust boundary back on the agent: earns its keep. `deckToolHandler`'s default deleted reopens spec 1b in five daemon readers: earns its keep. The measure deleted leaves spec 4 unmeasurable: earns its keep. No shallow module to fold; no fold slice.

## 4. Ubiquitous language

- **Author literal**: `pilot:<frontmatter name>`, the string an agent passes as `author`; equals its `agent_type`.
- **Passthrough**: the hook printing nothing because the author already equals `agent_type`.
- **Stamp**: the hook's `updatedInput` overwriting the author.
- **Voided call**: a classified call whose review the harness drops because a sibling was stamped.

## 5. Locked decisions

- **L1** The stored author is always the harness's `agent_type` (`""` for none). Passthrough only on exact string equality (`typeof author === 'string' && author === agentType`); everything else is stamped. No agent can claim another's author: the rows in spec 1 pin it. Rejected: passthrough on a known crew name (an agent could claim the pilot).
- **L2** An absent author equals `""` at the hook; the MCP entry fills `""` so the daemon reads it as today (spec 1b). Rejected: stamping an absent author (plain no-agent sessions keep voiding).
- **L3** The pilot's literal is `pilot:pilot`, matching `pilot start`. Rejected: `""` (every `pilot start` session would be stamped).
- **L4** One line per definition, no new section; the AUTHOR schema description reworded in the same slice so the four pins move once. Rejected: rules or skills carrying it (each runs inside an agent whose definition carries it).
- **L5** No `permissionDecision`, no allow-list, no autoMode change (M3 of the analysis): review is not loosened.
- **L6** Nothing a Gate 1 sign-off needs lives only in a slice file.
- The run's ADR is `docs/adr/0249-author-passthrough.md` (ADR 0249), amending ADR 0027's "always".

## 6. Assumed decisions

- **A1** The AUTHOR schema description reads `pilot:<your agent name>, as your definition says` instead of `set by the plugin`. Default taken. Trade: a few bytes on every deck tool in every pinned share. Rejected: keep it (it tells the agent not to pass what its definition asks).
  Verdict: stands — a description saying "set by the plugin" beside a definition saying "pass it" would be obeyed half the time
- **A2** The absent-author default lives in `deckToolHandler`, MCP calls only (L2). Default taken. Trade: one more line in the client. Rejected: stamp an absent author in the hook (keeps plain sessions voiding).
  Verdict: stands — the MCP handler is the one path every agent's call takes; the CLI's hook calls keep ADR 0027 A8
- **A3** Spec 4 is a post-landing check, not a Gate 2 blocker: Gate 2 holds on specs 1-3 plus the pre-fix number from the committed measure; the morning after landing the pilot runs the measure once and posts the after number on the ticket. Default taken. Trade: the bar is read after the code lands. Rejected: hold Gate 2 a night (a day of latency for a two-way door).
  Verdict: stands — the bar needs a night of runs; the user's morning-after step, recorded with deck_status step at Gate 2
- **A4** The measure is committed as `scripts/voided-after-deck.mjs` with a fixture test. Default taken. Trade: about 120 lines and a slice. Rejected: QA recreates a one-off (spec 4 says "the same measure"; the analyst's is gone).
  Verdict: stands — a bar nobody can re-measure is no evidence; the script is the only copy
- **A5** A Claude Code version bump reruns spec 3's two arms (the analyst's risk 2). Default taken: a line in the ADR, no automation. Trade: relies on someone reading it. Rejected: a CI probe (needs a live auto-mode session).
  Verdict: stands — one manual rerun per version bump costs less than a harness for a vendor behaviour
- red team: S1's first behaviour walked against `hooks/test/deck-author.test.js:43-46`: that row asserts a stamp the new hook no longer gives; S1 owns the file and rewrites it to "prints nothing", and spec 1b's client row covers what it protected.
- red team: `""` vs `undefined` traced through five daemon readers (Findings); without spec 1b a plain session would lose the question-shape check. Added 1b and L2.
- red team: S2 and S1 share no file; the literal only takes effect with S1, so S2 alone changes nothing at runtime (safe in either order). S2 owns all four pins and `deck/tools.mjs`, so no other slice moves a pin.
- red team: `pilot wait` (`bin/pilot.mjs:660`) calls `waitForReply` directly; the default goes in `deckToolHandler`, not `callDeckTool`, so the CLI's owner kind is unchanged.

## 7. Out of scope

- The 7 overnight classifier refusals (ticket itm_544936321105).
- The 20-minute yield; deck calls ordered last by prose.
- Identifying the caller inside the MCP server; any allow-list or autoMode change.
- A plain `/pilot:pilot` session's voids (agent_type absent, literal mismatched; stamped as today).

## 8. Slices

Width 3; longest stem 1

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | A matching deck call leaves its neighbours reviewed | 1, 1b, 3 | `hooks/deck-author.js`, `hooks/test/deck-author.test.js`, `deck/client.mjs`, `deck/test/client-author.test.mjs` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |
| S2 | Every deck-granted agent names its own author | 2 | `agents/pilot.md`, `agents/pilot-architect.md`, `agents/pilot-auditor.md`, `agents/pilot-co-pilot.md`, `agents/pilot-explorer.md`, `agents/pilot-lander.md`, `agents/pilot-problem-analyst.md`, `agents/pilot-qa.md`, `agents/pilot-teacher.md`, `deck/tools.mjs`, `scripts/test/author-literal.test.mjs` (new), `scripts/test/measure-prompt.test.mjs`, `scripts/test/qa-preview.test.mjs` | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S2](slices/S2.md) |
| S3 | The voided-call rate is one command | 4 | `scripts/voided-after-deck.mjs` (new), `scripts/test/voided-after-deck.test.mjs` (new), `scripts/test/fixtures/voided/` (new) | – | `pilot:typescript-reviewer` | [S3](slices/S3.md) |

S1 is the walking skeleton: hook to harness to daemon, proved by the scratch auto-mode pair.

## 9. Acceptance evidence

1. In a scratch auto-mode session, a deck call with the matching author and a Bash write in one response: the write runs; with author `"x"`: "gave no verdict" (spec 3).
2. The hook test's match row prints nothing and its five forgery rows are stamped (spec 1).
3. A no-author MCP post from a plain session reads as the pilot, byline and question shape as today (spec 1b).
4. The literal test lists 9 definitions, each naming its literal; a planted one fails (spec 2).
5. `node scripts/voided-after-deck.mjs` over 2026-12-01..landing prints the pre-fix rate; the morning after landing, the after rate ≤ 1% (spec 4, A3).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1, 1b, 3 |
| S2 | planned | – | – | – | – | 2 |
| S3 | planned | – | – | – | – | 4 |
| author-passthrough | planned | feat/author-passthrough | – | – | S1, S2, S3 | 1-4 |
