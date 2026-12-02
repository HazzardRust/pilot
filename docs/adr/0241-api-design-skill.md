---
status: proposed
date: 2026-12-02
tags: [skills, architect, fundamentalist, api, taste]
supersedes: []
superseded_by: []
paths: [skills/api-design/SKILL.md, agents/pilot-architect.md, agents/pilot-fundamentalist.md, docs/design/api-design-skill/architecture.md, docs/design/api-design-skill/notes.md]
---
# An API is read against its whole surface, by sourced questions the architect reads on demand

We decided that the crew judges an API by the `api-design` skill: look-fors only, each a question from the caller's side with the source it comes from, under five headings, the whole surface first. The architect reads it when a design adds or changes an API and names, in the artefact's §3, the whole surface each changed API belongs to. Implementers do not read it.

## Context

The crew designed and reviewed APIs soundly but without taste, and the user asked for a research-based skill aimed at what a model is weakest at: what the caller experiences, sending only what is needed, and reading the whole API when only part of it changes. The pilot's APIs are seven kinds (module exports, CLI verbs and their printed lines, deck routes, MCP tool schemas, hook payloads, file formats, agent brief and report shapes), and HTTP rules cover one of them. The research is `docs/design/api-design-skill/notes.md`.

## Decision

- **L1** The skill is this package's own work with its sources cited inline, not vendored.
- **L2** It defines **API surface** against `codebase-design`'s Interface and cites that skill for depth.
- **L3** It cites only sources `notes.md` marks read; a primary read through a secondary says "via". A page that states no date is cited with the year it was read.
- **L4** The fundamentalist's surface table lives in report item 1 after the decisions table; items 2-6 keep their numbers.
- **L5** The fundamentalist's report bound becomes about sixty-five lines plus one per surface row.
- **L6** The fundamentalist's scope discipline adds the whole surface of each touched API.
- **L7** This ADR records the locked and assumed decisions; the landing numbers it.
- **A1** The architect reads the skill on demand, one sentence in `## Read before you design` (the user's answer). An architect may judge a design has no API and skip it.
- **A2** The skill is short (under 100 lines) with five headings: the whole surface, whether it should exist, what the caller experiences, what crosses the boundary, how it changes. The second heading is the user's later line on missing and needless APIs, and stands apart because a missing API has no surface yet to read.
- **A3** The fundamentalist is reframed API-first: its domain is the feature's APIs, walked and reported one surface at a time, keeping its removals and test gaps (the user's answer; built in later slices).
- **A4** "Procedurally" is how an API acts: the skill asks whether an API hands its caller every item at once where steps, pages or increments would serve.

## Rejected

- **Adapting an API-guideline skill.** Those are rules a model already knows: naming, HTTP verbs, status codes, pagination parameters, versioning schemes.
- **Calling it "interface design".** The user's word is API.
- **Citing from memory.** A source not read is not cited.
- **Preloading the skill in the architect.** About 1-2k tokens on every spawn, against about 33 for one sentence.
- **A catalogue of about 250 lines.** The short skill is what the user chose.
- **Look-fors phrased as fixes, or reporting as ordered steps.** The skill says what to look for; the answer is the reader's.
- **The implementer reading it.** Implementers stay low-scoped.

## Consequences

- An architect designing an API change names the surface it belongs to and is asked whether an API is missing or needless.
- The architect's own share rises by 33 tokens.
- A source without a stated date reads "undated, read 2026" in the skill.
