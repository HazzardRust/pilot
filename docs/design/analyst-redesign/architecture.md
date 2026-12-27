# analyst-redesign: every proposal shows a redesign beside the cheapest fix

Ticket `itm_a58df08cb7b8` · base `hazzardrust-pilot` (cf8ba780) · built after self-right (`itm_820462de450e`) lands, an order the pilot holds · surface: false

**Differs from what you agreed.** You agreed that both analysts try a redesign on a copy. Only the opportunity analyst will: self-right, which you
signed on 23 December, ends the problem analyst's proposals, so it has nothing to show you a tried redesign in. It still looks for one every time.

## Overview

- **What changes**: Each proposal from an analysis now shows the cheapest fix beside a redesign, with what each gains and costs. The deck sends back a proposal that leaves the redesign out.
- **Why**: Proposals kept offering to cut down on something. The option to build it differently was missing, or lost in one line at the end.
- **What you'll notice**: Two lines per problem, Cheapest and Redesign. The redesign reads "handles this like that instead of this". When none makes sense, one line says what was looked at and why it fails.
- **Can it be undone**: Two-way door. A revert restores the old wording and drops the check; nothing stored changes. It affects only new proposals from an analysis.

## 1. Problem

The user: "we need to focus on optimisations, real restructures and re-engineering not just 'lets cut down on X', as in 'lets create something
that handles the objects like this instead of this'". Of the 29 analyst proposals stored on this deck, 0 say "instead of". The latest,
itm_e4d8d165a472, offers "skip" as the other route on all 3 decisions and leaves the re-engineering to one line: "Writing only what changed:
later … A database: never."

## 2. Spec

The pilot accepted these as the working spec; each stands *assumed* until the user signs Gate 1.

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | An analyst's proposal carries, for each cause, a `Cheapest:` line and a `Redesign:` line directly under it, reading "handles X like this instead of that". The deck refuses one with no pair or half a pair, and the refusal holds a sample pair to copy. | Test: 0 pairs and a half pair refused, 1 pair stored, the sample itself passes; the pilot's own proposal is untouched. |
| 2 | (practitioner: performance engineer) The best redesign is built small on a copy and measured with the command that gave the before number. Each line shows before → after and a cost; an untried one says `not tried, <why>`. | Test: a line with neither is refused. Run: 1 real case, its logbook holding the try and both numbers. |
| 3 | `Redesign: none fits, <shape looked at> fails: <fact>` is accepted; a bare "none fits" is refused. | Test: 1 of each. |
| 4 | Every candidate is labelled `trim`, `repair` or `redesign`. Doing less of the same is a trim and never fills the `Redesign:` line. | Test: a `Cheapest:` line with neither `trim` nor `repair` is refused. Read: the real case, 0 trims called a redesign. |
| 5 | The pair is shown whatever the ranking says, a redesign put at later or never included. Yes queues the one with the higher WANTs score from `## Candidates`, never `## Rank`'s value over cost, named above the pair; Change takes "redesign on 1" (A1). | Look: that case's proposal on the deck, 1 pair per cause. |
| 6 | An idea carries the pair too, its goal standing where a cause would (A2). | Read: 1 idea worked through ("can we make the deck faster?"). |
| 7 | (practitioner: software designer, "design it twice") The problem analyst names and scores at least 1 redesign per cause, or the `none fits` line, untried. What it does next depends on the fix that scored best (A3), as in the 4 rows of §2.2. | Read: 4 worked causes, one per row. |
| 8 | The opportunity analyst is "the non-linear thinker" (user). Its definition opens with that role and what it means: for each cause it first asks what shape would make the problem impossible, and looks for that before any next step along the current design. | Read: the definition's first paragraph. Run: the slow-deck case, at least 1 candidate per cause that changes what holds or does the work, logged before any `## Further` rung. |

**What the deck cannot judge.** Line 3: it sees that a shape and a reason are named, not that they are good ones. Line 4: it sees the label, not
whether the label is true. Line 1: it cannot count causes, so a cause left out entirely passes when another has its pair. A reader catches all
three: the user on the proposal, QA on the real case.

### 2.1 Edge cases

| # | Spec | Category | Case | Where it shows | What it says | What they can do next | Slice | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E1 | 1 | at and past a limit | 3 or more causes: pairs and table pass 1200 characters | the proposal | the pairs, then `Table: first reply` | the pairs stay in the body; the table goes in the first reply | S1 | test |
| E2 | 1 | failure halfway | A `Cheapest:` line with another line before its `Redesign:` | the refusal | the missing half, and the sample pair | repost, copying the sample | S1 | test |
| E3 | 1 | old data or an older version | The 29 stored proposals have no pair | the deck | unchanged | nothing: only a new post is checked | S1 | test |
| E4 | 1 | unsupported input | A call that bypasses the author hook, so the deck does not know an analyst posted it | nothing | – | nothing: the check is skipped (L2) | S1 | test |
| E5 | 2 | failure halfway | The try breaks or passes 30 minutes | the `Redesign:` line | `not tried, <why>` | Change, or Yes on the default | S2 | look |
| E6 | 4 | empty | Every candidate is a redesign, so no cheap fix exists | the `Cheapest:` line | `trim, leave it as it is; <before> → <before>; cost 0 slices` | pick the redesign | S2 | look |
| E7 | 6 | empty | An idea for something that does not exist yet | the `Redesign:` line | `none fits, a new shape for <thing> fails: nothing exists yet` | Yes on the option | S2 | look |
| E8 | 7 | more than one at once | Self-right gives up on a trim whose case is already with the opportunity analyst, and posts its own `Case:` | that report | `already with <state thread id>` | nothing: no second analyst starts | S2 | look |
| E9 | 7 | repeated | The trim landed and still scores best after the try | the line above the pair | `default: leave it as landed` | Yes queues nothing for that cause; "redesign on 1" queues it | S2 | look |

None found: 3, 5, 8; categories tried: empty, repeated, at and past a limit.

### 2.2 What the problem analyst does with a confirmed cause

| Best scored fix | What happens | What the user sees |
| --- | --- | --- |
| A `repair` inside self-right's bar | Self-right lands it; the analysis ends. | Self-right's closing line. The redesign looked at is in the `Decide` reply on the analysis's thread. |
| A `trim` inside the bar, and a redesign that meets the MUSTs | Self-right lands the trim, and the case also goes to the opportunity analyst. | The closing line, then the pair with `Cheapest: trim, already landed, …`. |
| A `trim` inside the bar, and `none fits` | Self-right lands it; the analysis ends. | As the first row. |
| Anything past the bar, a redesign included | The case goes to the opportunity analyst. | The pair. |

### 2.3 Added while building: S3, a slow scratch deck still stops

- **What was wrong**: `pilot deck --stop` could refuse to stop a scratch deck. The caller had reused a connection the deck had already closed after 5 s idle; the deck itself was not slow.
- **What changed**: the stop asks on a fresh connection each time, and waits up to 10 s for a deck that does answer late. It was not in the signed plan.

## 3. Findings

- `deck/question-shape.mjs` `proposalShapeGaps(body, { proposal })` is the deck's one check on a proposal's body, called once, from
  `deck/store-items.mjs` `postItem`, which already holds `author`. It imports `authorKind` from `deck/items.mjs`.
- `hooks/deck-author.js` replaces `author` with the calling agent's real type, so an agent cannot misname itself.
- `skills/opportunity-analysis/SKILL.md` `## Candidates` asks for 2 candidates that differ in kind and tries none; `## Rank` orders by value over
  cost; `## Propose` allows `fix`, `further`, `latent` and `extension` rows, none of them labelled a redesign.
- `skills/problem-analysis/SKILL.md` `## Decide` asks for any 2 candidate fixes.
- `skills/ticket-making/SKILL.md` `## The proposal` is the one form (ADR 0258); its table header is pinned by `scripts/test/ticket-making.test.mjs`
  and its first `text` fence is read by `deck/test/proposal.test.mjs`.
- ADR 0180: no test asserts a phrase in prose. The check is therefore the deck's, not a grep over the two methods.
- `deck/test/wait-as.test.mjs` posts a pairless proposal as `pilot:pilot-opportunity-analyst`: it breaks unless its body gains a pair.
- Self-right, signed at 78b637a7, S7: replaces the slices, minutes and passes bar with 100 changed lines in 5 files, and ends the problem analyst's
  ticket proposal. It owns `## Propose` of `problem-analysis`, both analyst agent files and `skills/pilot-problems/SKILL.md`.
- S7's returns are `self-right: …` **or** `case: …`, never both, and the pilot starts the opportunity analyst only when the case is past the bar. The smallest
  change is one optional field, `case: … · self-right <right id>`, which the pilot takes in place of the bar's numbers. It falls in 3 places S7 edits,
  so S2 owns them once self-right has landed. **unconfirmed** until then: S7's final wording; S2's behaviour 5 owns checking it.
- Self-right's closing line holds what broke, what changed and the commit (its spec 7), with no room for a redesign, so that stays in the logbook and the
  `Decide` reply, which the user can read.
- `node scripts/measure-prompt.mjs`: the opportunity analyst's own share is 5797 tokens. Neither analyst has a pin.

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Question shape (`deck/question-shape.mjs`) | `proposalShapeGaps(body, { proposal, author })` | the pair's grammar, who is held to it, the sample | in-process, pure |
| Proposal form (`skills/ticket-making/SKILL.md`) | the body's order, now with the pair | the pair's wording, which both methods point at | prose, one source |

Deletion test: without the first, the rule is prose only, which is how 29 proposals went by. A second function was folded in: one caller, one question ("is this proposal's body in shape?"). No fold slice.

## 4. Ubiquitous language

- **Redesign**: a candidate that changes what holds or does the work: the data's shape, who owns it, or the path it takes.
- **Trim**: a candidate that keeps the design and does less of it: fewer calls, less stored, archived sooner.
- **Repair**: a candidate that keeps the design and corrects a fault in it.
- **Pair**: one cause's `Cheapest:` line with its `Redesign:` line directly under it.
- **Try**: the smallest version of a redesign, built on a copy to get its after number; never the fix itself.

The first three go in `GLOSSARY.md`.

## 5. Locked decisions

- **L1** Every cause gets a redesign, tried on a copy, shown beside the cheapest fix: the user's Yes on itm_fc00917289de, narrowed by A3.
- **L2** The deck knows an analyst by the `author` the hook stamps, through `authorKind`. A call that bypasses the hook, or carries another author, skips the check. Rejected: guessing from the body's words.
- **L3** One check, inside `proposalShapeGaps`, with the sample pair in its refusal. Rejected: a second function beside it; a test on the skills' wording (ADR 0180).
- **L4** The form lives once, in ticket-making; the methods point at it. Rejected: a copy in each method (ADR 0258 L1).
- **L5** The 1200-character limit stays. With 3 or more causes the pairs stay in the body and the table moves to the first reply. Rejected: raising the limit, which moves every question.
- **L6** Grilling level: Functionality (user, itm_e96ce3990922).
- **L7** QA runs the changed method on the slow-deck case, on a copy of the store and a separate test deck, and compares its proposal with the one today's rules gave (user, itm_8dad1e9b3f39). S1 saves the case as `slow-deck-case.md` beside this file: causes, commands, before values, the commit and the store's size, with 0 lines of thread text or titles. Source: the logbook `deck-slow-logbook.md`, or, if the scratchpad was cleared, the copy its ticket carries.
- **L8** A redesign try never counts towards the 30-minute rule (user, "Leave the try out", itm_d2d9b5cd7db4). It holds with no rule of its own: self-right, which lands first, removes that rule, and the analyst it applied to no longer tries.
- **L9** "my best description for what the oppurtunity analyst should be is the non-linear thinker" (user, chat, 23 December 08:42Z). It is that analyst's role only; the problem analyst keeps its step-by-step method, which is what proves a cause. Rejected: the phrase alone, which changes nothing it does.
- **L10** The better score picks the default (A1), but a fix that only hides the symptom is never the default; leaner-runs spec 13's sentence stays word for word (user, "Never the default", itm_77afbe84675c).
- ADR: `docs/adr/NNNN-analyst-redesign.md`.

## 6. Assumed decisions

- **A1** (spec 5) Yes queues the one with the higher WANTs score from `## Candidates`, named on the line above the pair; `## Rank`'s value over cost never picks it, or the cheap trim wins by default again. Trades: a lower scored redesign is built only when asked for. Rejected: always the redesign, which makes runs bigger where the small fix does the same job; always the cheapest, today's habit. Answer (user): "The better scored one", itm_ea3429284df4. Level: functionality.
  Verdict: stands — the user chose it, itm_ea3429284df4
- **A2** (spec 6) Ideas carry the pair too. Trades: one more thing tried per idea. Rejected: confirmed causes only, which lets "can we make the deck faster?" come back with only trims. Answer (user): "Ideas too", itm_48fe5a7a44d5. Level: functionality.
  Verdict: stands — the user chose it, itm_48fe5a7a44d5
- **A3** (spec 7) Only the opportunity analyst tries and shows a redesign; §2.2 says when a cause reaches it. Trades: after a small repair, the redesign looked at is only in a thread reply; a trim costs one more Opus analysis. Rejected: trying it in both analyses, which builds it twice; letting a trim end the case, which hides the redesign faster than today. Accepted by the pilot. Level: functionality.
  Verdict: stands
- **A4** (spec 2) One try per cause, the best scored redesign only, at most 30 minutes; past that, `not tried, over 30 minutes`. Trades: a redesign that needs longer goes up with an estimate. Rejected: trying every redesign. Level: technical.
  Verdict: stands
- **A5** The run is built after self-right lands and edits its S7 text. Trades: it waits. Rejected: building first, which writes into a bar self-right deletes. Accepted by the pilot. Level: technical.
  Verdict: stands
- **A6** (spec 7) A case that comes with a landed trim is measured from the commit the case names, before the trim, so the pair's two gains share one before number. Trades: the after of the trim is read from the case, not run again. Rejected: measuring from the new tip, where the redesign looks smaller than it is. Level: technical.
  Verdict: stands
- red team: S1 walked against every `proposal: true` fixture: `wait-as.test.mjs` would break, so S1 owns it; `proposal.test.mjs` posts with no analyst author and is untouched; the other three store without the check.
- red team: S1 landing without S2 would refuse an analyst whose method never mentions the pair; the sample in the refusal is enough to repost, and both land in one feature.
- red team: `## Propose` of `opportunity-analysis` says only `now` rows become tickets, so a losing redesign given a row of its own would need a new rule. It gets no row: it lives in the pair, and "redesign on 1" swaps the `fix` row.
- red team: a trim's case fails the pilot's own check of the bar, which would tell the user and start nobody. S2 owns that line of `pilot-problems` (§3).
- red team: a trim self-right could not land raises a second case for one cause: E8.

## 7. Out of scope

- The proposal's look on either client, and its Yes and Change buttons.
- Self-right's bar and its commands.
- The pilot's own ticket proposals and its no-cause strategies.
- The auditor, which proposes from measurements and not from causes.
- Rewriting the 29 stored proposals.

## 8. Slices

Width 1; longest stem 2

| Slice | Spec | Files owned | After | Reviewers |
| --- | --- | --- | --- | --- |
| [S1](slices/S1.md) The deck refuses an analyst's proposal with no redesign | 1, 2, 3, 4 | `deck/question-shape.mjs`, `deck/store-items.mjs`, `deck/test/proposal.test.mjs`, `deck/test/wait-as.test.mjs`, `skills/ticket-making/SKILL.md`, `docs/design/analyst-redesign/slow-deck-case.md` (new) | – | `pilot:typescript-reviewer` |
| [S2](slices/S2.md) Both methods look for the redesign | 2, 4, 5, 6, 7, 8 | `skills/opportunity-analysis/SKILL.md`, `skills/problem-analysis/SKILL.md`, `agents/pilot-opportunity-analyst.md`, `agents/pilot-problem-analyst.md`, `skills/pilot-problems/SKILL.md` | S1 (the pair's form in ticket-making) | `pilot:typescript-reviewer` |

## 9. Acceptance evidence

1. On a test deck, itm_e4d8d165a472's body posted as the opportunity analyst is refused, the refusal showing a sample pair (1).
2. The same proposal with its pairs is stored and reads plainly (1, 3, 5).
3. The slow-deck case (L7) run on the changed method: its logbook holds the try and both numbers, its proposal 1 pair per cause, read beside the proposal today's rules gave (2, 4, 5, 8).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1, 2, 3, 4 |
| S2 | planned | – | – | – | S1 | 2, 4, 5, 6, 7, 8 |
| analyst-redesign | planned | feat/analyst-redesign | – | – | S2 | 1-8 |
