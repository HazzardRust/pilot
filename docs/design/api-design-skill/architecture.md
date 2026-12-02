## Overview

- **What changes**: A new `api-design` skill lists what to look for in any API, from its caller's side, each look-for traced to a source. The design step reads it when a plan adds or changes an API; the final design review makes APIs its focal point.
- **Why**: The crew designs and reviews APIs soundly but without taste, and the final review has had little impact. APIs are in everything, so judging them as a whole lifts the whole design.
- **What you'll notice**: Designs name the whole API a changed part belongs to. Review reports carry one row per API the feature touched, and name an API that is missing or should not exist.
- **Can it be undone**: Two-way door; a revert restores the old prompts. Prompt files, one skill and tests change, no code.

## 1. Problem

The user, verbatim at the top of ticket itm_11868dab18f7: "we need an api design skill. the primary user should be either the architect and possibly the fundamentalist. i want it to be research based and aimed at what llms arent the best at - taste. [...] what does the user experience? how do we network only what we need? the skill cant give problem solving advice, so it needs to be there to tell the agents what they should be looking for when making or analysing an api. [...] you have to look at the whole api or a larger part of the system when you are modifying just part of it. we can let the implementers stay low scoped. the fundamentalist doesnt seem to be having a very strong impact as of late, so i want to re-scope it's job a tiny bit - apis are in everything. we need it to think about doing things procedurally rather than in big chunks, make things feel smoother [...]"

## 2. Spec

Lines 1-4, 6, 7 confirmed by the pilot from the draft; line 8 is the user's, from the A4 answer; line 5 *assumed* pending A3.

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | `skills/api-design/SKILL.md` exists as this package's own work; every look-for ends with its source (author, title, year), and cites only a source `notes.md` marks read. | Pin test: 0 look-for lines without a source; `node scripts/check-provenance.mjs skills/` green (own work, no header); `notes.md` lists every source, unread ones marked. |
| 2 | The skill is look-fors only, as questions under five headings: the whole surface; whether it should exist; what the caller experiences; what crosses the boundary; how it changes. No how-to, no generic API rule. | Pin test reads the five `##` headings and refuses a heading matching how to / REST / naming / status code; read: 0 imperative fixes, 0 of the 10 excluded generic rules in `notes.md`. |
| 3 | A change to part of an API is read against the whole API it belongs to, or the larger part of the system it serves. | The skill's first section states the rule (pin); the architect's citation asks §3 to name the surface each changed API belongs to (pin); QA's real architect spawn (A5) writes that list: at least 1 named surface per changed API. |
| 4 | The architect reads the skill when a design adds or changes an API. | `agents/pilot-architect.md` names `skills/api-design/SKILL.md` and the condition (pin); `npm test` green with the architect pin raised by the measured delta, at most 60 tokens. |
| 5 | *assumed (A3)*: the fundamentalist preloads the skill and runs an **API pass**: one row per API the diff adds or changes, judged against the skill and the whole surface it belongs to, plus a row for an API the diff needed and lacks or added and did not need (spec 8). | Pins: `skills:` lists `api-design`; `## The API pass` sits after the decisions pass and before the subtraction pass and asks for missing and needless APIs; report item 1 asks for the API table. QA's real fundamentalist spawn on a merged feature's diff (A5) returns at least 1 API row. |
| 6 | Implementers stay low-scoped: their definition does not cite the skill. | `agents/pilot-implementer.md` absent from the feature diff (0 changed lines); pin: 0 occurrences of `api-design` in it. |
| 7 | The auditor's use of the fundamentalist (ADR 0127) still works: with no diff in its brief, the API pass writes one `no diff, no API pass` line. | Pin on the API pass sentence; read. |
| 8 | The skill asks when there should and should not be an API: a boundary that is missing (a caller handed every item at once, or reaching into another module's data, where an API loading in steps would serve) and one that should not exist (a pass-through, a boundary with one caller and nothing varying across it). Worked case: Rune deck pages that hold every item at once (the user's, not fixed here). | Pin: `## Whether it should exist` is the second heading, with at least 1 look-for for a missing API and 1 for a needless one, each sourced; the hand-everything-at-once look-for sits under What crosses the boundary (pin). |

practitioner: an API reviewer at Google or Stripe reads a change against the published surface and its callers, not the diff alone (AIP-180; Hyrum's Law), so spec 3 and spec 5 name the whole surface per row.
practitioner: Clarke's cognitive-dimensions walk starts from code a caller writes against the API (Muratori: "write the code that uses the API" first), so the skill's caller section asks for the usage code.
practitioner: the confirmation outside us is a real spawn on a real diff (A5), not a pin; pins hold the shape only.

## 3. Findings

- `agents/pilot-fundamentalist.md` (325 lines): passes decisions (:58), subtraction (:80), test (:108), evidence (:129), judgement with six principles (:150); weighing (:224); report item 1 = case against, item 4 = findings table (:260); scope discipline limits reading to artefact, diff, what it calls, grepped callers (:303). Preloads `codebase-design` only. No prompt-size pin.
- `agents/pilot-architect.md:6` preloads `vertical-slicing, codebase-design`; `## Read before you design` (:66) is where reading is listed. Own share 10767 tokens vs pin 10767.5 (`scripts/test/measure-prompt.test.mjs:272`): preloading a skill would raise the pin by its whole size.
- `skills/codebase-design/SKILL.md:19,23`: its glossary tells agents to avoid "API" for "Interface". The new skill defines **API surface** against Interface and cites codebase-design for depth instead of repeating it.
- `skills/design-review/SKILL.md` (40 lines, 3 questions) is the nearest shape: a taste pass of look-fors. `code-review` (standards, spec) does not overlap.
- Pins on the fundamentalist: `fundamentalist-case.test.mjs` (item 1 is The case against), `fundamentalist-decisions.test.mjs:54` (item 1 opens with the decisions table, before "strongest argument"; scope names §5, §6, §8), `fundamentalist-extensibility.test.mjs:38` (report item 4 is the findings table). So the API table goes inside item 1, after the decisions table, and no report item is renumbered.
- `scripts/test/pilot-agents.test.mjs:446` fails a `skills:` entry with no `SKILL.md`: the fundamentalist's preload needs S1's file first.
- `pilot-agents.test.mjs:656` names `skills/api-design/SKILL.md` in a planted temp tree only; unaffected.
- The user's worked case holds: `GET /api/view` takes no limit, page or cursor (`deck/server-routes.mjs:197-203`, `deck/rune/src/client.rs:59-65`); archive, items, settled home, thread messages, tickets, reports and notifications send and render every item (`deck/view/archive.mjs:13-21`, `deck/view/history.mjs:18-35`, `deck/view/thread.mjs:67`); only the home queue drops folded cards server-side (`deck/view/queue.mjs:77-78`). The skill may cite it as its example of a missing API; not fixed here.
- Fundamentalist reports are not persisted in any file (`crew-refusals/run.json:268`), so its impact cannot be measured from records.
- The pilot's APIs are seven kinds (`notes.md`, last section): module exports, CLI verbs and their printed lines, deck routes, MCP tool schemas, hook payloads, file formats, agent brief and report shapes. HTTP rules cover one, so look-fors are transport-agnostic.

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| The api-design skill | `skills/api-design/SKILL.md`: frontmatter `name`, `description`; `##` The whole surface, What the caller experiences, What crosses the boundary, How it changes | nothing: new | in-process (text) |
| The architect's reading list | `## Read before you design` sentence naming the skill and its condition | nothing | in-process (text) |
| The fundamentalist's passes | `skills:` field; `## The API pass`; Report item 1's API table | nothing | in-process (text) |

Deletion test: the skill has two readers that would each restate it; the passes section earns its keep (the report leans on it). No fold.

## 4. Ubiquitous language

- **API surface** (lasting, to `GLOSSARY.md`): every entry point one kind of caller crosses into a module or system, with what it promises; the whole a changed part is read against. _Avoid_: API (alone, for one function).
- **Look-for**: one question the skill asks of an API, with its source; never a fix.
- **API pass**: the fundamentalist's pass that writes one row per API the diff adds or changes.
- **Missing API**: a boundary a caller needs and lacks, so it takes everything at once or reaches into another module's data.

## 5. Locked decisions

- **L1** The skill is own work with sources cited inline, not vendored. Rejected: adapting an existing API-guideline skill; those are rules a model already knows.
- **L2** The skill defines API surface against codebase-design's Interface and cites it for depth; it repeats none of its principles. Rejected: renaming the skill to "interface design" (the user's word is API).
- **L3** The skill cites only rows `notes.md` marks read; a primary read through a secondary source says "via". Rejected: citing from memory.
- **L4** The API table lives in report item 1 after the decisions table; items 2-6 keep their numbers. Rejected: a new item 2 (breaks `fundamentalist-extensibility.test.mjs:38`).
- **L5** The report bound becomes about sixty-five lines plus one per API row. Rejected: a flat 65 (ADR 0179 A3), which a five-API feature would crowd out.
- **L6** The fundamentalist's scope discipline adds the whole surface of each touched API to what it reads. Rejected: diff-only reading, which contradicts spec 3.
- **L7** ADR `docs/adr/NNNN-api-design-skill.md` records L1-L6 and A1-A4, and that the API pass also names missing and needless APIs; the landing numbers it.

## 6. Assumed decisions

- **A1** (itm_c1581dd50dee, answered by the user: "On demand") The architect reads the skill on demand: one sentence in `## Read before you design`, ~40 tokens. Tradeoff: an architect may judge a design has no API and skip it. Rejected: preloading, ~1-2k tokens every spawn and the pin raised by the whole skill.
- **A2** (itm_05993a5e574f, answered by the user: "Short, four headings", posted before spec 8 added the fifth) The skill is short, ~80 lines: about 25 look-fors as questions under five headings, the whole-surface rule first, whether it should exist second (spec 8: its own heading, not under the whole surface, because a missing API has no surface to read yet). Tradeoff: some researched look-fors stay in `notes.md` only. Rejected: a ~250-line catalogue of all ~40, which reads as a checklist.
- **A3** (itm_a81a759c721e, the pilot's) The re-scope adds an API pass; subtraction, test, evidence and six principles stay. Tradeoff: ~30 more lines and a longer report. Rejected: a seventh principle only (weakest); an API-first reframe of every pass (rewrites half the file, breaks pins, needs an audit fallback).
- **A4** (itm_905025ca0105, answered by the user, resolved) "Procedurally" is about how an API acts: "on some pages of the rune deck it just holds every item on the page, all at once ... an api there, one that acts better and faster because it loads stuff procedurally". Taken: the skill asks whether an API hands its caller everything at once where steps, pages or increments would serve (Clarke, work-step unit; Nielsen's 1 s and 10 s limits; GraphQL, caller-chosen shape), and spec 8 added. Dropped: fixes stated as ordered steps; the pass reporting as it goes. Not fixed here: the Rune deck pages.
- **A5** (itm_eab93fbb07d2, the pilot's) QA runs a real architect and a real fundamentalist from the feature branch against an already-merged feature's diff in a scratch worktree.
- **A6** (itm_dd218f121341, the pilot's) Grilling depth: forks, answered by the user and resolved. Process record.

red team: walked S2 behaviour 1 against `pilot-agents.test.mjs:446`: a preload of a skill S1 has not landed fails the suite, so S2 is after S1 (the skill file). Walked L4 against the three report pins: a new item 2 broke `report.get(4)`, so the table moved inside item 1. Walked the API pass against the auditor's brief (ADR 0127, no diff): it would invent rows, so spec 7 added. Walked spec 4 against the architect pin's 0.5 headroom: S1 owns `measure-prompt.test.mjs` and raises the pin by the measured delta. Attacked a third slice for the architect citation alone: it shares S1's test and the skill seam, rejected.

## 7. Out of scope

Implementer, co-pilot, QA and pilot definitions; the evidence runner; deck code; persisting fundamentalist reports (found, widens the ask); an API linter; HTTP-specific rules.

## 8. Slices

Width 1; longest stem 2.

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | The architect reads an API against its whole surface | 1, 2, 3, 4, 6, 8 | `skills/api-design/SKILL.md` (new), `agents/pilot-architect.md`, `scripts/test/measure-prompt.test.mjs`, `scripts/test/api-design-skill.test.mjs` (new), `GLOSSARY.md`, `GLOSSARY-LOG.md`, `docs/adr/NNNN-api-design-skill.md` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |
| S2 | The fundamentalist judges every API the feature touched | 5, 7 | `agents/pilot-fundamentalist.md`, `README.md`, `scripts/test/fundamentalist-api.test.mjs` (new) | S1 (`skills/api-design/SKILL.md`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S2](slices/S2.md) |

## 9. Acceptance evidence

1. Read `skills/api-design/SKILL.md`: five headings, whole-surface rule first, every look-for a question with a source.
2. A real architect spawned from `feat/api-design-skill` on a small API change names the whole surface in its §3 (A5).
3. A real fundamentalist spawned on an already-merged feature's diff returns an API table in item 1, one row per touched API, and names any missing or needless API (A5).
4. `npm test` green; the new pins red on the base.

## 10. Status table

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | feat/api-design-skill-s1 | – | – | – | 1, 2, 3, 4, 6, 8 |
| S2 | planned | feat/api-design-skill-s2 | – | – | S1 | 5, 7 |
| feature | planned | feat/api-design-skill | – | C:/Users/jrylk/Projects/pilot-feat-api-design-skill | S1, S2 | 1-8 |
