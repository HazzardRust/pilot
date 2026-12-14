# grilling-levels: grill by kind of decision, Functionality or Technical + functionality

## Overview

- **What changes**: The first question of a run offers *Functionality*, *Technical + functionality* or *No grilling*, in place of *every*, *forks* or *No grilling*.
- **Why**: Today's levels sort decisions by whether their paths fork, so a decision about how the feature should feel can go unasked, and an internal detail that happens to fork is asked. Sorting by kind asks what you care about.
- **What you'll notice**: At Functionality you are asked what the feature does and every higher-level decision (API shape, caching, data structures, resources, where security is enforced), in your terms. Low-level choices stand assumed and are listed at Gate 1. At Technical + functionality you get those plus the low-level detail, and Gate 1's per-decision walk.
- **Can it be undone**: Two-way door: prose only, and a revert restores today's levels. A run already answered *forks* or *every* finishes on it.

## 1. Problem

The depth question sorts decisions by whether they fork. The user wants it sorted by kind: one level for functionality (what it does, plus every higher-level decision even where it dabbles in the technical, looking for taste and vision: how it should feel, look and operate) and one for technical + functionality (all of that plus the low-level detail, for technical people). Goal: a smaller intent gap. *No grilling* stays.

## 2. Spec

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | The run's depth question offers exactly three options: *Functionality*, *Technical + functionality*, *No grilling*. | Lint in `scripts/test/pilot-agents.test.mjs`: step 1 offers no *forks*/*every* option, red today, green after. QA run: the posted depth question shows those 3 options and 0 old names. |
| 2 | At Functionality the grilling asks what the feature does and every higher-level decision, named: API design, caching, basic data structures, resource allocation, where and how security is enforced; its aim is the user's taste and vision: how it should feel, look and operate. | Read: step 1 names all 5 kinds and the aim. QA scratch run at Functionality: each posted design question is one of those kinds or what-it-does. |
| 3 | A decision off that list is higher-level when its answer fixes something outside one module (what a user sees or does, a contract others build on, a cost or resource, where trust is enforced, existing data) and low-level when it sits behind one module's interface and could be swapped later with nothing outside noticing; unsure is asked as higher-level. *assumed A1* *practitioner: Ousterhout/Parnas, interface versus implementation* | Read: the rule in step 1, 1 sentence. Applied to the 9 L‹n› of `docs/design/verdict-pass/architecture.md` §5 in `notes.md`: 0 "cannot tell". |
| 4 | At Functionality no low-level question is posted, by the pilot or the architect: the architect tags each A‹n› `Level: functionality` or `Level: technical` and posts only the first; each low-level A‹n› stands assumed and is listed in the gate1 body beside its verdict. | Read: architect relay and step 3. QA scratch run at Functionality: zero low-level questions posted; the gate1 body lists all of the `Level: technical` A‹n›, at least one, as assumed. |
| 5 | At Technical + functionality the grilling asks everything Functionality asks plus the low-level detail, and Gate 1 is the per-decision walk before the gate1. *assumed A2* | QA scratch run at this level on the same draft: ≥ 1 low-level question the Functionality run did not post; walk items = locked decisions. |
| 6 | The pilot recommends Functionality, or Technical + functionality when the draft spec's bar is itself a low-level property (a latency or memory bound, a wire format, concurrency, migrating existing data); never *No grilling*. *assumed A3* | Read: step 1 names the 4 low-level triggers. Existing lint `Recommend[^.]*No grilling` stays green. |
| 7 | A run whose depth was recorded as *forks* or *every* finishes on it with no re-ask: *every* read as Technical + functionality, *forks* posting only the A‹n› whose paths fork, with no walk. | Read: one compatibility sentence in step 1. |
| 8 | No text the plugin ships tells an agent to offer *forks* or *every* as a depth. | The spec 1 lint over `agents/`, `skills/pilot-*`, `README.md`: zero hits outside spec 7's one sentence; both README mermaid edges reworded. |
| 9 | Functionality questions are put in the user's terms: each option says what the user would see, feel or do differently, not the implementation word. *practitioner: product-discovery interviewer* | Read: one clause in step 1. QA scratch run: each Functionality question body names an observable difference per option. |
| 10 | ADR 0287 records the change and supersedes ADR 0021; `GLOSSARY.md` gains **Grilling level**. | `npm run adr-index`: 1 row, 0021, reads superseded; `glossary.mjs match grilling` prints 1 entry. |

## 3. Findings

- `skills/pilot-planning/SKILL.md:29-39` step 1 depth question (*every*/*forks*/*No grilling*, recommendation rule); :72-80 step 2 brief (carries no depth today); :105-112 verdict pass ("At *forks* and *every*, only the standing A‹n› whose paths fork are posted"); :168-172 the Gate 1 walk at *every*.
- `agents/pilot-architect.md:131-150` stash rule and planning relay: posts every stashed question, with no level filter.
- `README.md:206-207` mermaid edges name every decision / only the forks.
- `scripts/test/pilot-agents.test.mjs:938-955` D25 lint (`Recommend[^.]*No grilling`); :979-1000 forbids `depth`, `forks`, `locked decision` in vendored `skills/grilling/SKILL.md`, so the levels live in the pilot's files, not the grilling skill (ADR 0021).
- ADR 0180 / crew-tests-behaviour L6: no test asserts a phrase in prose; a lint (pattern absent, structure present) is allowed with `// lint:`. The ticket's "pin test" evidence becomes a lint plus read and QA runs.
- `scripts/test/measure-prompt.test.mjs:128` architect own share pinned at 11174.5, measured 11174.5 (headroom 0); a raise carries its reason in its commit (ADR 0251).
- `scripts/test/lib/pilot-prose.mjs` `pilotProse()` = `agents/pilot.md` + `skills/pilot-*/SKILL.md`.
- No deck, hook or script code reads the depth (grep). `scripts/shipped-rules.json` covers `rules/` only; untouched.
- Overlap: `feat/leaner-runs` changes `README.md` (3 lines, not :206-207) and `agents/pilot-architect.md` (spec 10-13), possibly its pin; `feat/code-review-overhaul` touches none of these files. No version bump here (code-review-overhaul S7).
- `scripts/adr-allocate.mjs` rewrites `NNNN` in a changed ADR's front matter, so 0021's `superseded_by: [NNNN]` resolves at landing.

### Seams

| Seam | Interface | Folded behind it | Category |
|---|---|---|---|
| planning step skill | `### 1.` depth question (3 options, level rule, recommendation, compat); `### 2.` brief field `grilling level`; `### 3.` verdict-pass filter, Gate 1 walk | none | in-process (text the pilot reads by path) |
| architect prompt | `## The planning relay`: `Level:` tag on each A‹n›, post filter | none | in-process (agent definition) |
| old-depth lint | `test('no shipped text offers forks or every as a depth')` over `pilotProse()`, architect, README | the D25 lint stays beside it | in-process (test) |

Deletion test: each survives (no other place states its rule). No fold changes code: no fold slice.

## 4. Ubiquitous language

- **Grilling level** — the run's answer to the depth question: *Functionality*, *Technical + functionality* or *No grilling*. Not "depth mode". Lasting: `GLOSSARY.md`.
- **Higher-level decision** — one whose answer fixes something outside one module (spec 3). Not "big decision".
- **Low-level decision** — one behind one module's interface, swappable later unnoticed. Not "minor".
- **Level tag** — the `Level: functionality|technical` line on an A‹n›, written by the architect, judged at the verdict pass.

## 5. Locked decisions

- **L1 The levels live in the pilot's files**: `skills/pilot-planning/SKILL.md` and `agents/pilot-architect.md`; the vendored `grilling` skill is not edited (ADR 0021, pinned at `pilot-agents.test.mjs:994`). Rejected: an adaptation in `grilling` (breaks the pin and the re-sync).
- **L2 Evidence is a lint, reads and QA runs**, never a phrase pin (ADR 0180). Rejected: the ticket's pin test.
- **L3 The architect classifies, the pilot judges**: each A‹n› carries a level tag; the verdict pass may overturn it. Rejected: the pilot classifying alone (it sees the A‹n› only after the architect posted it).
- **L4 Compatibility is one sentence**, not a migration: depth acts in steps 1-3 and on a re-cut, so only re-cuts of in-flight runs read an old answer. Rejected: rewriting recorded answers.
- **L5 Architect pin raised by the added sentence (≤ 60 tokens)**, reason in the commit. Rejected: trimming unrelated architect text to fit (out of scope).

## 6. Assumed decisions

- **A1 The line between higher- and low-level** (itm_3e0ac5cb11b6). Default: spec 3's rule, unsure asked. Trades: some borderline technical questions still reach the user at Functionality. Rejected: a fixed list; "ask only if it forks".
  Answer: default taken, on the deck's timer default, not a press (itm_3e0ac5cb11b6).
  Verdict: stands — deck default on itm_3e0ac5cb11b6, not a press; it keeps every item on the user's own list higher-level
- **A2 Gate 1 walk only at Technical + functionality** (itm_a74bdf968af4). Default: walk there; Functionality gets the gate1 alone. Trades: no second look, item by item, at higher-level decisions already answered. Rejected: a walk of higher-level decisions at Functionality.
  Answer: default taken, on the deck's timer default, not a press (itm_a74bdf968af4).
  Verdict: stands — deck default on itm_a74bdf968af4, not a press
- **A3 The recommendation** (itm_d9d64110bc16). Default: spec 6. Trades: schema, auth, money and a public API no longer force the deeper level, since Functionality covers them. Rejected: always Functionality; today's trigger list.
  Answer: default taken, on the deck's timer default, not a press (itm_d9d64110bc16).
  Verdict: stands — deck default on itm_d9d64110bc16, not a press
- **A4 Grilling depth: forks** (itm_e1267f27c468, closed on the deck's timer default, not a press). Default: *forks*, only decisions whose paths produce materially different deliverables are asked, no Gate 1 walk; this run plans under the old levels it replaces (spec 7). Trades: fewer of this run's decisions reach the user item by item. Rejected: *every* (slower to Gate 1 on a prose-only change).
  Verdict: stands — deck default on itm_e1267f27c468, not a press
- **A5 QA environment: this machine, scratch repo** (itm_e14552d3bdec, closed on the deck's timer default, not a press). Default: QA loads `feat/grilling-levels`' plugin in a throwaway repository on this machine and starts two planning runs on one draft, one per level, comparing the questions each posts. Trades: a scratch draft, not a real feature, so question kinds are judged on a small sample. Rejected: static reads only (show the text landed, not that a pilot sorts by kind).
  Verdict: stands — deck default on itm_e14552d3bdec, not a press: QA runs on this machine in a scratch repo

## 7. Out of scope

- A deck refusal of a low-level question at Functionality (no mechanical classifier exists).
- Editing the vendored `grilling` skill; a version bump; rewording *No grilling*.

## 8. Slices

Width 2; longest stem 1

| Slice | Spec | Files owned | After | Reviewers | File |
|---|---|---|---|---|---|
| S1 The depth question offers Functionality and Technical + functionality | 1, 2, 3, 5, 6, 7, 8, 9, 10 | `skills/pilot-planning/SKILL.md`, `scripts/test/pilot-agents.test.mjs`, `README.md`, `GLOSSARY.md`, `docs/adr/0287-grilling-levels.md` (new), `docs/adr/0021-grilling-depth-is-the-users-to-set-once-per-run.md` | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |
| S2 The architect posts only higher-level stashes at Functionality | 4 | `agents/pilot-architect.md`, `scripts/test/measure-prompt.test.mjs` | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S2](slices/S2.md) |

S1 and S2 share no file; both write against §4's **Level tag** and **Grilling level**, defined here, so neither waits.

red team: attacked (1) S1's lint against S2's file: the lint reads `agents/pilot-architect.md`, which S2 edits; S2 adds no old name, so S1 is green either order. (2) The measure-prompt pin: S2 owns it; S1 adds nothing to the architect or `agents/pilot.md` (step skills are outside the pilot's measured share). (3) The D25 test regex reads step 1 by heading; S1 keeps the heading. (4) `pilot-agents.test.mjs:994` forbids `depth` in the grilling skill: no slice touches it. None found beyond these.

## 9. Acceptance evidence

1. A scratch planning run's depth question shows *Functionality*, *Technical + functionality*, *No grilling* (spec 1).
2. At Functionality its design questions are what-it-does and the five named kinds, each in user terms (spec 2, 3, 9); 0 low-level posted; the gate1 lists the low-level A‹n›s as assumed (spec 4).
3. At Technical + functionality on the same draft, ≥ 1 low-level question more, and the walk before the gate1 (spec 5).
4. The recommendation reads the draft spec (spec 6); a recorded *forks* re-cut posts only forking A‹n› (spec 7).
5. `pilot test` green with the old-depth lint (spec 1, 8); `adr-index` and `glossary.mjs match` (spec 10).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
|---|---|---|---|---|---|---|
| S1 | planned | – | – | – | – | 1, 2, 3, 5, 6, 7, 8, 9, 10 |
| S2 | planned | – | – | – | – | 4 |
| grilling levels | planned | feat/grilling-levels | – | – | S1, S2 | 1-10 |
