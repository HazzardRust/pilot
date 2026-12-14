# plain-words: Gate 2 answers "better or worse, be honest", and every agent writes plainly

## Overview

- **What changes**: Gate 2 opens with a straight answer: was this ticket better or worse, what got better, what got worse or costlier, how sure and why, and what to press. The checks stay below it. Every agent that writes to you follows one plain-words rule.
- **Why**: "i rarely ever read gate 2's … it was just a bunch of over-technical slop", so you clicked past them.
- **What you'll notice**: The Gate 2 card reads like the honest reply you asked for. Questions and reports use everyday words and full sentences.
- **Can it be undone**: Two-way door. A revert brings back the old wording, and nothing stored changes.

## 1. Problem

The user clicks past Gate 2 without reading it, because it opens with a technical table. They would read a straight, honest answer to "was this ticket a regression or an improvement", in plain words and still backed by evidence, with the checks behind it. QA's reply on itm_be8263281036 (2026-12-14T11:52Z) is the one they called "fitting for a gate 2 and all i would be interested in reading". They want the same plainness in every thread they read. They named Matt Pocock's "caveman" skill as inspiration.

## 2. Spec

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | A gate2 opens by answering "was this ticket a regression or an improvement, be honest". It has five labelled parts in order: `Straight answer:`, `Better:`, `Worse or costlier:`, `How sure:`, `My read:` (what the poster would press). No table line and no `Security:` line comes before `My read:`. The deck refuses a gate2 that breaks this, naming the five labels. | `gate2-answer` test: the 11:52 reply fixture, and itm_be8263281036's own body as a fixture; QA's scratch-run gate2 read cold | 1 refusal for the old body (it opens with `Security:` and a table); 0 refusals for the 11:52 reply unedited; 5 of 5 parts in order |
| 2 | Every claim in the answer keeps its evidence in plain words: a count, a before and after, or what was looked at. The answer, from `Straight answer:` to the first table, `Security:` or `## ` line, holds no sha, file path, item, slice, decision or finding id, or ADR number. Crew role names are not checked here (A7). *practitioner: plain-language editor: count the jargon in the real text* | `plainProblems` test; `gate2-answer` test | 0 such tokens in an accepted answer; each refusal quotes its token, escaped, at most 40 chars; a 200 KB adversarial body is answered in under 1 s |
| 3 | The checks table, fix rows, shas, `Security:` line, assumed decisions, hiccups and questions queued stay on the gate2, complete, below the answer. The existing table and `Security:` checks are unchanged. | `gate2-checks-table`, `gate2-evidence` and `short-path-gate2` tests green with answer-first fixtures | 0 existing checks removed; the table is present in the scratch gate2 |
| 4 | The Gate 2 rule names the five parts and gives one illustration, the 11:52 reply, marked as illustration only. The skill and the deck use one label list. | `plain-words-skill` test; read | 5 labels in the skill equal to the deck's `ANSWER_PARTS`; 1 illustration |
| 5 | Every other thread the user reads follows one plain-words rule in one place, for every agent that posts or relays: questions, walkthroughs, reports, Human steps, chat replies, hand-backs. Each agent's Voice section points at it, and none still says "sacrifice grammatical accuracy". | `crew-voice` test over 12 definitions; one item of each kind from QA's scratch run, read cold | 12 of 12 Voice sections name `skills/plain-words`; 0 carry the grammar line (8 today, §3) |
| 6 | The caveman skill was inspected before anything was taken. Its ideas are written in pilot's own words, and nothing was installed. | §3 Caveman row; the skill's provenance comment; the diff | URL and commit named; 0 third-party files added |
| 7 | A read-only count over the deck store gives, per kind: the number of items, the median words per sentence, and jargon tokens per 100 words; for gate2s, how many open with the five-part answer. It is run once before, on today's store, and once on QA's scratch store. *practitioner: plain-language editor: before and after on the real text* | `measure-wording` test on a fixture store; QA's two runs in the report | gate2s opening with the answer: 0 before, every one after; jargon per 100 words in gate2 answers at most 1 |

*Cannot mean here*: the deck cannot judge honesty or plainness. It checks shape and tokens only. A cold read covers the rest (QA, then the user at Gate 2). A gate2 already open when this lands is not re-checked: the check runs only when an item is posted.

## 3. Findings

- **Gate2 writers**: QA on a full run (`agents/pilot-qa.md:238-241`, body "the run's report … under the credential-free checks table"). The pilot on the short path (`skills/pilot-concluding/SKILL.md:94-98`, `agents/pilot.md:181`). Neither says what the body opens with.
- **Gate2 checks**: `deck/gate2-evidence.mjs` `gate2EvidenceGaps` (:128) runs `fullRunGaps`, `shortPathGaps` and `securityGaps`. It is pure apart from one injected git read, and it applies only to a ticket whose plan has `surface` or is short path. `store-items.mjs` joins the gaps into one refusal, and is at 792 lines (bar 800, `facades.test.mjs`). The new check adds no line there.
- **Rendering**: the HTML card shows the first 6 lines or 400 chars of a body (`deck/ui/render-cards.mjs:152,346`), so an answer-first body puts the answer on the card. The thread page shows the whole body (`render-pages.mjs:475`). No gate2 fold exists.
- **Plain check today**: `scripts/pr-overview.mjs` `overviewProblems` (:51) refuses slice, item and decision ids, ADR numbers and crew role names, and caps sentences at a 20-word average. It is used by `check-slices.mjs:26`, `feature-pr.mjs`, `release.mjs`. The deck already imports from `scripts/` (`gate2-checks.mjs`, `gate2-base.mjs`).
- **The grammar line**: "sacrifice grammatical accuracy for conciseness" sits in 8 definitions. The line numbers are where "grammatical" falls; a wrapped line starts one before. `agents/pilot.md:105-106`, `pilot-architect.md:294-295`, `pilot-auditor.md:95-96`, `pilot-explorer.md:84`, `pilot-opportunity-analyst.md:159`, `pilot-problem-analyst.md:149`, `pilot-qa.md:258`, `pilot-teacher.md:97-98`. The lander and co-pilot have no Voice section. The implementer and fundamentalist have one without the line.
- **Voice pins**: `scripts/test/crew-voice.test.mjs` requires a Voice section in 10 definitions and bans brevity wording ("be brief", "less verbose").
- **Prompt pins** (`measure-prompt.test.mjs`, `qa-preview.test.mjs`), headroom in tokens: explorer 0.25, qa 1, pilot 5.5, architect 8.75. A preloaded skill is counted again for every agent that loads it. A pointer costs only its own words.
- **Caveman** (spec 6): `https://github.com/mattpocock/skills`, `skills/productivity/caveman/SKILL.md` at `221ffca96736afefdc08ca7cf0b3965e9ea83f41`. It was deleted upstream at `7d3ada97`. It is one 1,821-byte `SKILL.md`, MIT, with no hooks, no settings, no `.mcp.json`, no credentials, no network calls or telemetry. The repo ships `.claude-plugin/plugin.json` and, on `main`, a `marketplace.json` listing no hooks or servers. Its ideas: "technical substance stays, only fluff dies"; `[thing] [action] [reason]. [next step]`; code and quoted errors kept exact; an "auto-clarity" exception (full prose for security, irreversible actions and multi-step sequences); drop articles, filler and hedging; fragments; abbreviations; arrows for cause; a persistent mode with trigger phrases. Taken (A2): substance stays and fluff goes, literal text kept exact, the clarity exception (already ours). Not taken: fragments, abbreviations, arrows, dropped articles, the mode and its triggers. These save tokens and make a cold read harder. The fetch tool returned a summary, not raw bytes, so nothing is quoted from it.
- **Overlap**: feat/fewest-user-steps (itm_e99604f3cc29, PR #271) owns `agents/pilot.md` § Writing to the user and :326 (S4, S8), `agents/pilot-qa.md` § The procedure (S6), `skills/pilot-concluding/SKILL.md` step 9 (S4, S6), a new `skills/pilot-walkthrough`, `skills/wizard`, and pins in `measure-prompt.test.mjs`. It does not touch `gate2-evidence.mjs` or `pr-overview.mjs`. code-review-overhaul, grilling-levels and gate1-over-plain-questions are already in the base.

**Seams** (deepening pass):

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Plain words check | `plainProblems(text, roles)` in `scripts/pr-overview.mjs` | the token list and the sentence average, out of `overviewProblems`; sha, path and finding-id tokens added; linear patterns and a length bound | in-process |
| Gate2 answer | `gate2AnswerGaps(body)`, `ANSWER_PARTS` in `deck/gate2-answer.mjs` (new) | the five labels, their order, the answer's end, its tokens | in-process |
| Gate2 evidence | `gate2EvidenceGaps(ticket, fields, changedNames)` | now also the answer gaps, first | in-process |
| Plain words rule | `skills/plain-words/SKILL.md` (new), pointed at by each Voice section | the voice rule out of 8 copies; the Gate 2 shape | prompt text |
| Wording count | `wordingCounts(items, roles)` in `scripts/measure-wording.mjs` (new) | per-kind counts over a store | in-process |

Deletion test: removing `plainProblems` would put two copies of the token list back, in the overview and the gate2 checks, so it stays as the one fold (S1, under 200 lines). Removing `gate2-answer.mjs` would push lines into `gate2-evidence.mjs` (212), so the new module stays. The rule skill removes 8 copies of one paragraph.

## 4. Ubiquitous language

- **Plain answer**: the opening of a gate2: its five labelled parts, up to the first table, `Security:` or `## ` line.
- **Answer parts**: `Straight answer:`, `Better:`, `Worse or costlier:`, `How sure:`, `My read:`, in that order.
- **Jargon token**: a sha, file path, item, slice, decision or finding id, or ADR number in text a person reads.
- **Plain-words rule**: `skills/plain-words/SKILL.md`, the one rule for text the user reads.

## 5. Locked decisions

- **L1** Grill depth: forks, the user's choice on itm_d2113695ce90.
- **L2** The answer check lives in a new `deck/gate2-answer.mjs`, called first from `gate2EvidenceGaps`, under the same plan guard. Rejected: a check in `store-items.mjs` (792 of 800 lines), and a new item field for the answer (schema, store, HTML and Rune).
- **L3** One token list, `plainProblems`, serves the overview check and the gate2 check. Patterns are linear, with no nested quantifiers, and text is bounded: an answer over 3,000 chars is one refusal and is not scanned further. A refusal quotes the token with backticks stripped, cut to 40 chars. Rejected: a second list in the deck, which would drift.
- **L4** The labels are fixed words, checked at line start, in order. Text before `Straight answer:` is allowed, such as the 11:52 reply's "Answer below." line. Rejected: requiring `Straight answer:` as the first line, which would refuse the exemplar.
- **L5** The run's ADR is `docs/adr/NNNN-plain-words.md` (ADR NNNN); the landing numbers it. It amends ADR 0219 (the plain overview's token list is now shared).

## 6. Assumed decisions

- **A1** The checks go below the answer with no fold (default). Cost: they are on screen on the thread page. Rejected: a "Show the checks" fold in the web deck and the window app, about 2 more slices on screens fewest-user-steps is changing. Question itm_e751ee5f134f. Answered: closed on its default, "Under the answer" (deck `DEFAULT`, 2026-12-14), not by the user's press.
  Verdict: stands — assumed: under the answer, no fold; itm_e751ee5f134f closed on its timer, not the user's press
- **A2** Agents write short full sentences in everyday words. The grammar line is deleted from all 8 definitions, and only caveman's "substance stays, fluff goes" and its clarity exception are taken. Cost: notes run a little longer. Rejected: caveman style (fragments, abbreviations, arrows), which saves words but reads worse cold. Question itm_26301accc16b. Answered: closed on its default, "Full sentences" (deck `DEFAULT`, 2026-12-14), not by the user's press.
  Verdict: stands — assumed: full sentences, grammar line deleted; itm_26301accc16b closed on its timer, not the user's press; the user asked to "speak plainly", and caveman was named as inspiration only
- **A3** A gate2 posted from an older prompt after this lands is refused, naming the five labels, and its poster rewrites it. A gate2 already open is not re-checked. Cost: one refused post per in-flight run. Rejected: a grace window keyed on the plan's date.
  Verdict: stands — a refusal naming the five labels is recoverable, and no open gate2 is re-checked
- **A4** Each Voice section points at the rule ("before you write to the user, follow `${CLAUDE_PLUGIN_ROOT}/skills/plain-words/SKILL.md`") instead of preloading it. Cost: an agent may skip the read; QA's cold read and the count (spec 7) catch it. Rejected: preloading into 12 agents, which adds the skill to every pin.
  Verdict: stands — the prompt pins have under 1 token of headroom on two agents, so a pointer is the only edit that fits
- **A5** The deck refuses non-plain words only in a gate2 answer. Other kinds get the rule in the prompt, and the count measures them. Rejected: refusing questions or reports, which legitimately carry `Research:` lines, ids and paths.
  Verdict: stands — the user asked for a readable Gate 2 first; a refusal on every kind would block chat replies on false positives
- **A6** The implementer, fundamentalist and co-pilot get the rule too, since `main` relays their hand-backs. Cost: a few tokens per definition.
  Verdict: stands — their reports are relayed to the user, so the user reads their words too
- **A7** Crew role names ("QA", "the pilot") are not jargon in the gate2 answer. The user meets both names on the deck, and the exemplar speaks as "I". Rejected: the overview's role ban there.
  Verdict: stands — the exemplar the user praised says QA and I; it must pass unedited
- **A8** QA's environment: a scratch deck with its own `PILOT_DECK_DIR` and port, and a small real ticket run under `claude --plugin-dir` on `feat/plain-words`. The live deck on 4321 is read only by the spec 7 count, as a file copy.
  Verdict: stands — the user chose a scratch deck for the sibling ticket on itm_60e1a456238c today; the count only reads a local copy
- red team: S2 changes how every planned-ticket gate2 is posted. Six test files post one (`gate2-checks-table`, `gate2-evidence`, `short-path-gate2`, `phase`, `ticket-state`, `replan`), so S2 owns their fixtures. The other gate2 tests post on unplanned tickets, which are not checked (grep `surface: (true|false)|sliceCount`, 2026-12-14).
- red team: the 11:52 reply has `Security: not triggered` inside a bullet. The answer's end is a line starting `Security:`, so a bullet does not end it. It also names `/pilot:security-sweep` and `agents/, hooks/`: the path token needs a `dir/name.ext` shape, so neither is jargon. S2's fixture is the reply unedited.
- red team: S1 adds sha and path tokens to the shared list, which changes the overview check. Existing artefacts are checked only when re-run. `check-spec.test.mjs` fixtures carry no sha or path (S1 checks this); a token in an overview was already against `skills/pr-overview` ("No file paths").

## 7. Out of scope

A fold of the checks (A1, unless chosen); deck refusals on other kinds (A5); rewriting gate2s already posted; the walkthrough and wizard step shapes (fewest-user-steps); reading-level scores beyond the count in spec 7; installing or vendoring any caveman file.

## 8. Slices

Width 2; longest stem 4

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | One plain-words check for the overview and the gate2 | 2 | `scripts/pr-overview.mjs`, `scripts/test/pr-overview.test.mjs` | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |
| S2 | The deck refuses a gate2 that does not open with the plain answer | 1, 2, 3 | `deck/gate2-answer.mjs` (new), `deck/gate2-evidence.mjs`, `deck/test/gate2-answer.test.mjs` (new), gate2 fixtures in `deck/test/{gate2-checks-table,gate2-evidence,short-path-gate2,phase,ticket-state,replan}.test.mjs` | S1 (`plainProblems`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S2](slices/S2.md) |
| S3 | The plain-words rule and the Gate 2 shape, in one skill | 4, 5, 6 | `skills/plain-words/SKILL.md` (new), `docs/adr/NNNN-plain-words.md` (new), `GLOSSARY.md` | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S3](slices/S3.md) |
| S4 | Both gate2 writers write the plain answer | 1, 4, 5 | `agents/pilot-qa.md` (§ Concluding, § Voice), `skills/pilot-concluding/SKILL.md` (step 9), `agents/pilot.md` (§ Writing to the user, :181), `scripts/test/plain-words-skill.test.mjs` (new), `scripts/test/qa-preview.test.mjs`, `scripts/test/measure-prompt.test.mjs`, `scripts/test/crew-voice.test.mjs` | S2 (`ANSWER_PARTS`), S3 (`skills/plain-words`); waits: fewest-user-steps landed | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S4](slices/S4.md) |
| S5 | Every other agent points at the plain-words rule | 5 | `agents/pilot-{architect,auditor,explorer,teacher,problem-analyst,opportunity-analyst,implementer,fundamentalist,lander,co-pilot}.md` (§ Voice), `scripts/test/measure-prompt.test.mjs`, `scripts/test/crew-voice.test.mjs` | S4 (`measure-prompt.test.mjs`, `crew-voice.test.mjs`); waits: fewest-user-steps landed | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S5](slices/S5.md) |
| S6 | A count of jargon and sentence length over the deck's threads | 7 | `scripts/measure-wording.mjs` (new), `scripts/test/measure-wording.test.mjs` (new) | S2 (`ANSWER_PARTS`, `gate2AnswerGaps`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S6](slices/S6.md) |

S2 is the walking skeleton. A gate2 goes from `deck_post` through the shared check to a refusal, or to the card showing the answer. S1, the fold it stands on, comes first.

- red team: S4 and S5 edit the files fewest-user-steps owns (`agents/pilot.md`, `agents/pilot-qa.md`, `skills/pilot-concluding/SKILL.md`, `measure-prompt.test.mjs`). They start only after feat/fewest-user-steps lands and `feat/plain-words` merges the base. S1, S2, S3 and S6 share no file with it and start at once.
- red team: the explorer has 0.25 tokens of headroom. S5 deletes the grammar line (about 9 tokens) and adds a shorter pointer, so it ends at or under the pin. No pin is raised without a measured reason in the commit.
- red team: S3's skill and S2's labels could drift. S4 owns the pin test that reads both, so the drift fails the gate.
- red team: S5 adds Voice sections to the lander and co-pilot. The lander runs headless on an allow list (`deck/lander.mjs:41-53`) that names `Skill` but not `Read`, so a read of the plugin root may be refused. The lander's section names the skill for its `Skill` tool (`pilot:plain-words`), not a path.

## 9. Acceptance evidence

On a scratch deck (A8), with a small real ticket run under `claude --plugin-dir` from `feat/plain-words`:
1. The run's gate2 card shows the straight answer, not a table. The thread page shows the five parts, then the checks table and `Security:` below (spec 1, 3).
2. Read cold, each claim in the answer has a count, a before and after, or a named check, with no sha or path (spec 2).
3. A gate2 rebuilt from itm_be8263281036's old body is refused, naming the five labels; the 11:52 reply posts unedited (spec 1, 4).
4. One question, one report and one hand-back from the run read plainly in full sentences (spec 5).
5. `node scripts/measure-wording.mjs --store <copy of today's deck.json>` against the scratch store: gate2s opening with the answer go from 0 to all, and jargon per 100 words falls (spec 7).
6. The ADR's provenance names caveman's URL and commit, and the diff adds no third-party file (spec 6).

## 10. Status table

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 2 |
| S2 | planned | – | – | – | S1 | 1, 2, 3 |
| S3 | planned | – | – | – | – | 4, 5, 6 |
| S4 | planned | – | – | – | S2, S3 | 1, 4, 5 |
| S5 | planned | – | – | – | S4 | 5 |
| S6 | planned | – | – | – | S2 | 7 |
| feature | planned | feat/plain-words | – | – | S1-S6 | 1-7 |
