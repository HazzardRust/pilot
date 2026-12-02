## Overview

- **What changes**: A new `api-design` skill lists what to look for in any API, from its caller's side, each look-for traced to a source. The design step reads it when a plan adds or changes an API. The final design review now walks a feature one API at a time and also judges efficiency and performance.
- **Why**: The crew designs and reviews APIs soundly but without taste, and the final review has had little impact. APIs are in everything, so judging them as a whole lifts the whole design.
- **What you'll notice**: Designs name the whole API a changed part belongs to. Review reports are organised by API, name an API that is missing or should not exist, and give each efficiency finding a number.
- **Can it be undone**: Two-way door; a revert restores the old prompts. Prompt files, one skill and tests change, no code.

## 1. Problem

The user, verbatim at the top of ticket itm_11868dab18f7: "we need an api design skill. the primary user should be either the architect and possibly the fundamentalist. i want it to be research based and aimed at what llms arent the best at - taste. [...] what does the user experience? how do we network only what we need? the skill cant give problem solving advice, so it needs to be there to tell the agents what they should be looking for when making or analysing an api. [...] you have to look at the whole api or a larger part of the system when you are modifying just part of it. we can let the implementers stay low scoped. the fundamentalist doesnt seem to be having a very strong impact as of late, so i want to re-scope it's job a tiny bit - apis are in everything. we need it to think about doing things procedurally rather than in big chunks, make things feel smoother [...]"

On A3: "the domain which it targets should be api's [...] giving it the api's to look at will let it have a systems understanding. but we need to expand the scope of it's goals - not just worry about the longevity of the code base, but also efficiency and performance." and "we should keep the stuff that is working, but api first is useful".

## 2. Spec

Lines 1-4, 6, 7 confirmed by the pilot from the draft; 8 from the user's A4 answer; 5 and 9 from the user's A3 answer.

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | `skills/api-design/SKILL.md` exists as this package's own work; every look-for ends with its source (author, title, year), and cites only a source `notes.md` marks read. | Pin test: 0 look-for lines without a source; `node scripts/check-provenance.mjs skills/` green (own work, no header); `notes.md` lists every source, unread ones marked. |
| 2 | The skill is look-fors only, as questions under five headings: the whole surface; whether it should exist; what the caller experiences; what crosses the boundary; how it changes. No how-to, no generic API rule. | Pin test reads the five `##` headings and refuses a heading matching how to / REST / naming / status code; read: 0 imperative fixes, 0 of the 10 excluded generic rules in `notes.md`. |
| 3 | A change to part of an API is read against the whole API it belongs to, or the larger part of the system it serves. | The skill's first section states the rule (pin); the architect's citation asks §3 to name the surface each changed API belongs to (pin); a real architect spawn (A5) writes that list: at least 1 named surface per changed API. |
| 4 | The architect reads the skill when a design adds or changes an API. | `agents/pilot-architect.md` names `skills/api-design/SKILL.md` and the condition (pin); `npm test` green with the architect pin raised by the measured delta, at most 60 tokens. |
| 5 | The fundamentalist's domain is the feature's APIs: it preloads the skill, maps every API surface the diff adds or changes (and any missing or needless one, spec 8), and walks its subtraction, test and judgement passes one surface at a time; changed lines behind no surface are one **internal** group. Report item 1 carries one row per surface; every finding names its surface or `internal`. | Pins: `skills:` lists `api-design`; `## The API walk` sits after the decisions pass and before the subtraction pass; item 1 asks for the surface table; item 4's findings table has a surface column. A real fundamentalist spawn on a merged feature's diff (A5): at least 1 surface row, 100% of findings carry a surface or `internal`. |
| 6 | Implementers stay low-scoped: their definition does not cite the skill. | `agents/pilot-implementer.md` absent from the feature diff (0 changed lines); pin: 0 occurrences of `api-design` in it. |
| 7 | The auditor's use of the fundamentalist (ADR 0127) still works: with no diff in its brief, the API walk writes one `no diff, no API walk` line and the rest runs as today. | Pin on that sentence; read. |
| 8 | The skill asks when there should and should not be an API: a boundary that is missing (a caller handed every item at once, or reaching into another module's data, where an API loading in steps would serve) and one that should not exist (a pass-through, one caller and nothing varying across it). Worked case: Rune deck pages that hold every item at once (the user's, not fixed here). | Pin: `## Whether it should exist` is the second heading, with at least 1 sourced look-for for a missing API and 1 for a needless one; the hand-everything-at-once look-for sits under What crosses the boundary (pin). |
| 9 | The fundamentalist's goal widens from longevity to efficiency and performance: principle 5 judges work per call, calls per task, and items and bytes per response; each such finding states its cost as a count (calls, items, bytes or ms) read from the diff or a run. | Pins: `Why this step exists` names efficiency and performance; principle 5 is **Efficiency, performance and scalability of the code path.** and still leaves whole-system scalability to the architect at Gate 1; item 4 asks an efficiency row for its count. A real spawn (A5): every efficiency finding carries at least 1 number. |

practitioner: an API reviewer at Google or Stripe reads a change against the published surface and its callers, not the diff alone (AIP-180; Hyrum's Law), so spec 3 and spec 5 name the whole surface per row.
practitioner: Clarke's cognitive-dimensions walk starts from code a caller writes against the API (Muratori: "write the code that uses the API" first), so the skill's caller section asks for the usage code.
practitioner: a performance reviewer counts before judging (round trips, items per response; Nielsen's 1 s and 10 s limits), so spec 9 asks every efficiency finding for a number.
practitioner: the confirmation outside us is a real spawn on a real diff (A5), not a pin; pins hold the shape only.

## 3. Findings

- `agents/pilot-fundamentalist.md` (325 lines): passes decisions (:58), subtraction (:80), test (:108), evidence (:129), judgement with six principles (:150), principle 5 scalability of the code path (:191); weighing (:224); report item 1 = case against, item 4 = findings table (:260); scope discipline (:303). Preloads `codebase-design` only. No prompt-size pin.
- The fundamentalist's record (two explorers for the pilot, 144 runs): kept share flat at 0.78 / 0.69 / 0.78 across thirds; kept lines mostly removals (~224) and test gaps (~287), decision findings ~15; drops 129 as nit, cost or rule of three vs 69 "does not hold"; evidence tools mostly do not return (87 friction rows mutation, 73 coverage). So removals and test gaps are what works and stay; the evidence pipeline is itm_46013fec464a, not this ticket, and the runner's contract is unchanged.
- The test pass already aims at seams (`:110`, ADR 0082): an API surface is the seam a test should cross, so the per-surface walk asks no new thing of it.
- `agents/pilot-architect.md:6` preloads `vertical-slicing, codebase-design`; `## Read before you design` (:66). Own share 10767 tokens vs pin 10767.5 (`scripts/test/measure-prompt.test.mjs:272`).
- `skills/codebase-design/SKILL.md:19,23` tells agents to avoid "API" for "Interface". The skill defines **API surface** against Interface and cites codebase-design for depth.
- `skills/design-review/SKILL.md` (40 lines, 3 questions) is the nearest shape. `code-review` does not overlap.
- Pins on the fundamentalist: `fundamentalist-case.test.mjs` (item 1 is The case against), `fundamentalist-decisions.test.mjs:54,63` (item 1 opens with the decisions table before "strongest argument"; scope names §5, §6, §8), `fundamentalist-extensibility.test.mjs:27,38,43` (principle 5 title, item 4 findings table, principle 5's Gate 1 sentence), `fundamentalist-terms.test.mjs` (judgement section). Every `##` heading stays, so only the principle 5 title pin moves (S3).
- `scripts/test/pilot-agents.test.mjs:446` fails a `skills:` entry with no `SKILL.md`: the preload needs S1's file first.
- The user's worked case holds: `GET /api/view` takes no limit, page or cursor (`deck/server-routes.mjs:197-203`, `deck/rune/src/client.rs:59-65`); archive, items, settled home, thread messages, tickets, reports and notifications send and render every item (`deck/view/archive.mjs:13-21`, `deck/view/history.mjs:18-35`, `deck/view/thread.mjs:67`); only the home queue drops folded cards (`deck/view/queue.mjs:77-78`). Not fixed here.
- The pilot's APIs are seven kinds (`notes.md`): module exports, CLI verbs and printed lines, deck routes, MCP tool schemas, hook payloads, file formats, agent brief and report shapes. Look-fors are transport-agnostic.

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| The api-design skill | `skills/api-design/SKILL.md`: `name`, `description`; five `##` headings | nothing: new | in-process (text) |
| The architect's reading list | `## Read before you design` sentence naming the skill and its condition | nothing | in-process (text) |
| The fundamentalist's walk | `skills:`; `## The API walk`; the subtraction, test and judgement passes run per surface; Report item 1's surface table, item 4's surface column | the three passes' order, under the walk | in-process (text) |
| The fundamentalist's goal | `## Why this step exists`; principle 5; item 4's count ask | nothing | in-process (text) |

Deletion test: the skill has two readers that would each restate it; the walk replaces nothing it could delete, since each pass it orders is what the record keeps. No code fold.

## 4. Ubiquitous language

- **API surface** (lasting, to `GLOSSARY.md`): every entry point one kind of caller crosses into a module or system, with what it promises; the whole a changed part is read against. _Avoid_: API (alone, for one function).
- **Look-for**: one question the skill asks of an API, with its source; never a fix.
- **API walk**: the fundamentalist's ordering of its passes, one API surface at a time.
- **Internal group**: the changed lines behind no API surface, walked last.
- **Missing API**: a boundary a caller needs and lacks, so it takes everything at once or reaches into another module's data.

## 5. Locked decisions

- **L1** The skill is own work with sources cited inline, not vendored. Rejected: adapting an API-guideline skill; those are rules a model already knows.
- **L2** The skill defines API surface against codebase-design's Interface and cites it for depth. Rejected: renaming it "interface design" (the user's word is API).
- **L3** The skill cites only rows `notes.md` marks read; a primary read through a secondary says "via". Rejected: citing from memory.
- **L4** The surface table lives in report item 1 after the decisions table; items 2-6 keep their numbers. Rejected: a new item 2 (breaks `fundamentalist-extensibility.test.mjs:38`).
- **L5** The report bound becomes about sixty-five lines plus one per surface row. Rejected: a flat 65 (ADR 0179 A3).
- **L6** The fundamentalist's scope discipline adds the whole surface of each touched API. Rejected: diff-only reading, which contradicts spec 3.
- **L7** ADR `docs/adr/NNNN-api-design-skill.md` records L1-L9 and A1-A8; the landing numbers it.
- **L8** (A3, the user's) Still the fundamentalist, same goal; its domain is the feature's APIs, walked and reported per surface; removals and test gaps kept; goals widen to efficiency and performance. The evidence runner's contract is unchanged.
  overridden: rewrites about half the definition and its pins, grows the ticket from 2 slices
- **L9** (A5, the user's: "fine 2 opus spawns") Acceptance runs a real architect and a real fundamentalist, both Opus, from the feature branch on an already-merged feature's diff in a scratch worktree.

## 6. Assumed decisions

- **A1** (itm_c1581dd50dee, answered by the user: "On demand") The architect reads the skill on demand: one sentence, ~40 tokens. Tradeoff: an architect may judge a design has no API and skip it. Rejected: preloading, ~1-2k tokens every spawn.
  Verdict: stands — the user chose on demand on itm_c1581dd50dee
- **A2** (itm_05993a5e574f, answered: "Short, four headings") Default taken: short, ~80 lines, about 25 sourced look-fors, whole-surface rule first. Five headings, not four, because spec 8 is the user's own later line and is its own heading (a missing API has no surface to read yet). Rejected: a ~250-line catalogue.
  Verdict: stands — default taken, the deck closed itm_05993a5e574f unanswered; five headings because spec 8 is the user's later line
- **A3** (itm_a81a759c721e) answered by the user: API-first reframe; built as L8.
  Verdict: stands — the user chose the API-first reframe on itm_a81a759c721e, keeping what works
- **A4** (itm_905025ca0105, answered) "Procedurally" is how an API acts: the skill asks whether an API hands its caller everything at once where steps, pages or increments would serve (Clarke, work-step unit; Nielsen; GraphQL), and spec 8 added. Dropped: fixes as ordered steps; reporting as it goes. Not fixed here: the Rune deck pages.
  Verdict: stands — the user's answer on itm_905025ca0105
- **A5** (itm_eab93fbb07d2) answered by the user; built as L9.
  Verdict: stands — the user chose real spawns on itm_eab93fbb07d2
- **A6** (itm_dd218f121341) Grilling depth: forks, answered. Process record.
  Verdict: stands — the user chose forks on itm_dd218f121341
- **A7** Nothing moves to QA. Tradeoff: the fundamentalist keeps the glossary-terms check and the evidence pass, which are not API-shaped. Rejected: moving the terms check to QA (QA reads the whole branch too, but it costs QA tokens and moves `fundamentalist-terms.test.mjs` for no kept-findings gain the record shows); moving the evidence pass (its problems are itm_46013fec464a's).
  Verdict: stands — default taken, the deck closed itm_180398c318c9 unanswered after 20 min; the queued itm_46013fec464a owns the evidence pass, so moving it now would collide
- **A8** Removals and test gaps run inside each surface's walk (what behind this surface could go; does a test cross this surface's seam), and the internal group gets the same two passes last. Tradeoff: a removal spanning two surfaces is reported once, under the surface it serves. Rejected: keeping subtraction and test as whole-diff passes after the walk, which leaves the report diff-shaped and the API focus a preface.

red team: walked S2's first behaviour against `pilot-agents.test.mjs:446`: S2 is after S1 (the skill file). Walked keeping every `##` heading against the five fundamentalist pin files: only principle 5's title pin moves, owned by S3 with its reason. Walked S2 and S3 against one file: both edit `agents/pilot-fundamentalist.md`, so S3 is after S2. Walked the walk against the auditor's no-diff brief: it would invent surfaces, so spec 7's line. Walked S2's size: ~60 definition lines + ~90 test lines, under 400. Attacked merging S3 into S2: two risks (reframe, new goal) in one slice; kept apart.
  Verdict: stands — keeps removals and test gaps, which the user asked to keep; no queued ticket touches the walk

## 7. Out of scope

Implementer, co-pilot, QA and pilot definitions; the evidence runner and its failures (itm_46013fec464a); persisting fundamentalist reports; deck code; an API linter; HTTP-specific rules.

## 8. Slices

Width 1; longest stem 3.

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | The architect reads an API against its whole surface | 1, 2, 3, 4, 6, 8 | `skills/api-design/SKILL.md` (new), `agents/pilot-architect.md`, `scripts/test/measure-prompt.test.mjs`, `scripts/test/api-design-skill.test.mjs` (new), `GLOSSARY.md`, `GLOSSARY-LOG.md`, `docs/adr/NNNN-api-design-skill.md` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |
| S2 | The fundamentalist walks a feature one API at a time | 5, 7 | `agents/pilot-fundamentalist.md`, `README.md`, `scripts/test/fundamentalist-api.test.mjs` (new) | S1 (`skills/api-design/SKILL.md`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S2](slices/S2.md) |
| S3 | The fundamentalist counts efficiency and performance | 9 | `agents/pilot-fundamentalist.md`, `README.md`, `scripts/test/fundamentalist-extensibility.test.mjs`, `scripts/test/fundamentalist-efficiency.test.mjs` (new) | S2 (`agents/pilot-fundamentalist.md`, `README.md`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S3](slices/S3.md) |

## 9. Acceptance evidence

1. Read `skills/api-design/SKILL.md`: five headings, whole-surface rule first, every look-for a question with a source.
2. A real Opus architect spawned from `feat/api-design-skill` on a small API change names the whole surface in its §3 (L9).
3. A real Opus fundamentalist spawned on an already-merged feature's diff returns a surface table in item 1, every finding naming a surface or `internal`, any missing or needless API named, and every efficiency finding with a number (L9).
4. `npm test` green; the new pins red on the base.

## 10. Status table

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | feat/api-design-skill-s1 | – | – | – | 1, 2, 3, 4, 6, 8 |
| S2 | planned | feat/api-design-skill-s2 | – | – | S1 | 5, 7 |
| S3 | planned | feat/api-design-skill-s3 | – | – | S2 | 9 |
| feature | planned | feat/api-design-skill | – | C:/Users/jrylk/Projects/pilot-feat-api-design-skill | S1, S2, S3 | 1-9 |
