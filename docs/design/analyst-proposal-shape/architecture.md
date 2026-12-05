# analyst-proposal-shape: proposals lead with the question and the decisions, stats after

## Overview

- **What changes**: A ticket proposal on the deck now opens with its question on the first line, then one plain line per decision with its routes, the default and what the default costs. The stats table comes after, as extra reading, and what does not fit goes in the first reply. The deck refuses a proposal whose first line is a table or asks nothing.
- **Why**: The opportunity analyst's first proposal opened with a 16-row stats table; you had to ask "alright so what is the question here?".
- **What you'll notice**: The next analyst proposal reads like its follow-up reply did: "Queue these 6 tickets?", then the choices, then the table.
- **Can it be undone**: Two-way door. A revert restores the old wording and drops the refusal; nothing stored changes shape.

## 1. Problem

The opportunity analyst's proposal itm_a2f84d1cca4f (1129 chars) opened with a context line and a 7-column, 16-row table; the user could not find the ask. Its follow-up reply ("The question: queue these 6 tickets? … T1 (biggest win): …") was what the user wanted: "just give me the high level of what the decisions are, then you can include a table for extra reading … i want the decisions, the possible routes given to me." The problem analyst's proposal follows the same form and has the same risk.

## 2. Spec

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | An opportunity analyst's proposal opens with the question on its first line, then one plain-words line per decision: its routes, the default and the default's cost, no stats. *practitioner: Minto / BLUF memo writer, answer first* | read: the definition and ticket-making `## The proposal` say so and show the case reshaped as the worked example; run (QA): the reshaped case posted on a scratch deck | worked example ≤ 1200 chars, line 1 ends `?`, 0 table rows before the last decision line |
| 2 | The stats table (ticket-making's columns plus opportunity-analysis's Kind, Rooted in, After bar, Value, Risks, Owner, When) follows as extra reading; columns over the 1200-char cap go in the first reply, never before the decisions. | read: ticket-making `## The proposal` and opportunity-analysis `## Propose` order it so, naming itm_a2f84d1cca4f as the case; run (QA): the reshaped post | first `\|` line after the last decision line |
| 3 | The problem analyst's proposal follows the same order; its routes are each row's chosen fix against the rejected ones. | read: its definition and problem-analysis `## Propose` | 2 files, each naming the shape in at most 1 sentence; 0 copies of the column list |
| 4 | The deck refuses a proposal whose first non-blank body line is a table row or holds no `?`, naming the shape; any poster, the pilot's own included. *assumed A1, A2* | test: `proposalShapeGaps` and `deck_post`, failing before the change; run (QA): the original case body refused on a scratch deck | 1 case body refused, 1 reshaped body stored |

The draft's "checked on the next analysis" cannot be shown in this run; spec 1-2's run evidence replaces it, and the next real analysis is read after landing (§9 item 4).

## 3. Findings

- `skills/ticket-making/SKILL.md:76-101` `## The proposal`: the one form all proposers follow (pilot, both analysts). It says "its body naming the source thread and carrying one table", and nothing about order or the question. `scripts/test/ticket-making.test.mjs:119` pins the header row `| # | Ticket | Holds | Why together | Found | Estimate | Position |`; kept.
- `agents/pilot-opportunity-analyst.md:107-122` and `agents/pilot-problem-analyst.md:102-120` defer the form to ticket-making and handle Yes / Change.
- `skills/opportunity-analysis/SKILL.md:121-128` adds eight columns to every row: the source of the wall. `skills/problem-analysis/SKILL.md:158-159` lists per-row fields (cause, IS / IS NOT, chosen and rejected fixes, risk, before, after bar, estimate).
- `deck/store-items.mjs:108` caps a question's body, proposals included, at `MAX_QUESTION_CHARS` 1200 (`deck/tools.mjs:123`). `:118` calls `questionShapeGaps`, which binds only pilot, architect and QA with a `recommended` (`deck/question-shape.mjs:12,30`); a proposal carries none, so no `Research:` line is due.
- `deck/store-core.mjs:528` already refuses a proposal with `ticket` or `blocking`; `deck/items.mjs:726` keeps a proposal from holding a gate.
- `agents/pilot.md:55,92`: the pilot posts proposals by ticket-making's rule; left unchanged (its pin, `measure-prompt.test.mjs:108`, has 0 headroom). The deck refusal teaches the shape when the pilot has not loaded ticket-making.
- `scripts/test/measure-prompt.test.mjs` pins pilot, architect and explorer only; none preloads ticket-making or the analysis skills, so no pin moves.
- Fixtures through the check: `deck/test/proposal.test.mjs:23` ("Three tickets, one per surface.") and `deck/test/wait-as.test.mjs:167` ("Three tickets"). `moot`, `default-taken` and `blocked-default` post through `postStored`, which skips `postItem`.
- The case store row: itm_a2f84d1cca4f by `opportunity-analyst`, `proposal: true`, 1129 chars, line 1 "Autonomy remedies, ticket itm_916cf5c53fc9. Threads: …".

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Question shape (`deck/question-shape.mjs`) | `questionShapeGaps(body, opts)`, `barGaps(body, opts)`, `proposalShapeGaps(body, { proposal })` | the proposal's first-line grammar and its refusal text | in-process (pure) |
| Proposal form (`skills/ticket-making/SKILL.md` `## The proposal`) | the body order: question line, decision lines, table | the order both analyst definitions and both analysis skills point at | prose, one source |

Deletion test: delete `proposalShapeGaps` and the rule lives only in prose three files repeat; it earns its keep beside the two body-line checks already there. The analyst definitions keep a one-clause pointer, not a copy of the shape. No fold slice.

## 4. Ubiquitous language

- **Question line**: a proposal body's first non-blank line, holding a `?`, answerable by its options.
- **Decision line**: one plain line after it: the decision, its routes, the default and the default's cost.
- **Extra reading**: the stats table after the decision lines, and any first reply carrying its overflow columns.

## 5. Locked decisions

Grilling depth is `forks` (itm_1acd25561797): only the forks go to the user; the rest are taken as defaults below.

- **L1** The shape lives once, in ticket-making's `## The proposal`; the analyst definitions and analysis skills point at it. Rejected: the shape written into each analyst definition (three copies drift).
- **L2** The check is a pure function in `deck/question-shape.mjs`, called in `postItem` beside `questionShapeGaps`. Rejected: a check in the `deck_post` tool layer, or a change to the tool description (it changes every agent's pinned share).
- **L3** The table header row stays as pinned; the analysis skills' extra columns move to "extra reading" by order, not by a new table. Rejected: a second table format.
- **L4** Nothing a Gate 1 sign-off needs lives only in a slice file.
- The run's ADR is `docs/adr/NNNN-analyst-proposal-shape.md` (ADR NNNN); it amends ADR 0143 L4 (a proposal is a flag) with its body's shape.

## 6. Assumed decisions

The pilot put spec 4's fork to the user as itm_b474f320ef4f (Accept / prose only, no deck refusal); A1 and A2 ride on it (first posted as itm_70956fa4b2a6, itm_e1626beb2694, folded into it).

- **A1** (spec 4) The refusal covers **every proposal**, the pilot's own too. Trade: two test fixtures reworded; a pilot that forgets is refused once. Rejected: analysts only (an author gate; the pilot's itm_ba54e92293f1 also opened "From your feedback…").
  Verdict: stands — user pressed Accept on itm_b474f320ef4f: the deck check covers every proposal
- **A2** (spec 4) The check is **question first**: line 1 holds a `?` and is not a table row. Trade: a proposal phrased as a statement is refused and reposted. Rejected: only "no table first", which would have passed the case's line 1.
  Verdict: stands — user pressed Accept on itm_b474f320ef4f: line 1 is the question
- **A3** One slice, Opus, `pilot:security-reviewer` (it edits `agents/` and `skills/`). Trade: no width; about 120 changed lines in one review. Rejected: prose and deck check as two side-by-side slices (two implementers and reviews for ~60 lines each).
  Verdict: stands — one slice, Opus, security-reviewer; no queued ticket shares its files before it lands
- **A4** QA environment: a scratch deck on its own port with a temp `PILOT_DECK_DIR`, its daemon run from a qa worktree of `feat/analyst-proposal-shape`, never 4321. Rejected: a real analysis in the run (cannot be had on demand).
  Verdict: stands — scratch deck from a qa worktree, as earlier runs
- red team: walked spec 4's test against every `proposal: true` fixture. Two go through `postItem` (`proposal.test.mjs:23`, `wait-as.test.mjs:167`) and break unless reworded: both are in S1's files. `moot.test.mjs:108`, `default-taken.test.mjs:83`, `blocked-default.test.mjs:63` use `postStored` and are untouched.
- red team: walked spec 1's bar against the cap. The case's table alone is 1129 chars, so the worked example cannot carry all 16 rows plus decisions in 1200: S1's example keeps the table to `# · Ticket · Estimate · Position` rows that fit and names the first reply for the rest; the bar is the example's own length.
- red team: attacked the pin. pilot.md is untouched and none of the edited skills is preloaded by a pinned agent; a slice that "also tidies" pilot.md:55 breaks `measure-prompt.test.mjs:108`, so S1 prohibits it.

## 7. Out of scope

- `agents/pilot.md` and the `deck_post` tool description (pinned shares).
- The proposal's options (Yes / Change stay); routes are named in the body and answered by reply.
- The deck UI's proposal card; itm_7024e9e9c188 (gate1 over plain questions), which touches neither file set.
- The ticket body's shape (ticket-making `## The body`).

## 8. Slices

Width 1; longest stem 1

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | A proposal opens with its question and decisions, stats after | 1, 2, 3, 4 | `skills/ticket-making/SKILL.md`, `agents/pilot-opportunity-analyst.md`, `agents/pilot-problem-analyst.md`, `skills/opportunity-analysis/SKILL.md`, `skills/problem-analysis/SKILL.md`, `deck/question-shape.mjs`, `deck/store-items.mjs`, `deck/test/proposal.test.mjs`, `deck/test/wait-as.test.mjs`, `docs/adr/NNNN-analyst-proposal-shape.md` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |

S1 is the walking skeleton and the whole run: prose shape → deck refusal → a reshaped post stored.

## 9. Acceptance evidence

On the scratch deck (A4):
1. The original case body (itm_a2f84d1cca4f's text) posted as a proposal is refused, the refusal naming the question line (spec 4).
2. ticket-making's worked example posted as a proposal is stored: line 1 a question, decision lines next, table after, ≤ 1200 chars (spec 1, 2).
3. The two analyst definitions and both analysis skills read in the diff point at that shape (spec 1-3).
4. After landing: the next analyst proposal on the live deck opens with its question; read on the ticket, not Gate 2 evidence.

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1, 2, 3, 4 |
| analyst-proposal-shape | planned | feat/analyst-proposal-shape | – | – | S1 | 1-4 |
