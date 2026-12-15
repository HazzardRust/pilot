---
status: proposed
date: 2026-12-15
tags: [prompts, skills, gate2, wording, plain-words]
supersedes: []
superseded_by: []
paths: [skills/plain-words/SKILL.md, deck/gate2-answer.mjs, deck/gate2-evidence.mjs, scripts/pr-overview.mjs, scripts/measure-wording.mjs, GLOSSARY.md, docs/design/plain-words/architecture.md]
---
# Every agent writes to the user by one plain-words rule, and a gate2 opens with a plain answer

We decided that one skill, `skills/plain-words/SKILL.md`, holds the rule for every text the user reads, and the
shape a gate2 opens with: five labelled parts that answer "was this ticket better or worse, be honest", with the
checks below them. Agents point at the skill from their Voice sections rather than preload it, and the deck refuses a
gate2 whose opening breaks the shape. Run `plain-words`, `docs/design/plain-words/architecture.md`. This amends
ADR 0219: the plain overview's token list is now shared with the gate2 check.

## Context

The user clicked past Gate 2 without reading it, because it opened with a technical table: "it was just a bunch of
over-technical slop". They said one reply was the part worth reading: QA's straight answer on a security-review
ticket, on 2026-12-14. Eight crew definitions told agents to "sacrifice grammatical accuracy for conciseness", and the
same paragraph sat in each of them. The user named Matt Pocock's "caveman" skill as inspiration.

The caveman skill was inspected before anything was taken. It is `https://github.com/mattpocock/skills`,
`skills/productivity/caveman/SKILL.md` at commit `221ffca96736afefdc08ca7cf0b3965e9ea83f41`, deleted upstream at
`7d3ada97`. It is one 1,821-byte file under MIT, with no hooks, no settings, no MCP server, no credentials and no
network calls. The fetch returned a summary rather than raw bytes, so no sentence of it is quoted here or in the skill.

## Decision

- **Taken from caveman, in pilot's own words**: technical substance stays and filler goes; code, commands and quoted
  errors stay exact; full prose where a misread costs most (a security risk, an irreversible step, an ordered
  sequence), which pilot's voice rule already held.
- **Not taken**: sentence fragments, abbreviations, arrows for cause, dropped articles, and its persistent mode with
  trigger phrases. Each saves tokens and makes a cold read harder, and the user asked to be spoken to plainly (A2).
- **Nothing vendored**: no file from that repository is added, so the skill carries a credit comment, not a
  provenance header, and `vendor/` gets no ledger row.
- **A2** Short, full sentences in everyday words. The grammar line is deleted from all eight definitions.
- **A4** Each Voice section points at the skill instead of preloading it: the prompt pins have under one token of
  headroom on two agents, and a preloaded skill is counted again for every agent that loads it.
- **Spec 4** The skill names the five parts, `Straight answer:`, `Better:`, `Worse or costlier:`, `How sure:`,
  `My read:`, in the deck's order, and shows QA's reply once, marked as an illustration whose sentences are never
  reused.
- **L3** One token list, `plainProblems`, serves the overview check and the gate2 check.

## Alternatives rejected

- Caveman's style whole: fewer words per note, but fragments and abbreviations read worse cold, which is the problem.
- Installing or vendoring the caveman skill: one file of ideas does not need a pinned copy or a re-sync.
- Preloading the skill into every agent: it adds the skill to every prompt pin, and two pins have no room.
- Keeping the rule in each Voice section: eight copies of one paragraph drift.

## Consequences

- Notes to the user run a little longer, since articles and full sentences stay.
- An agent may skip the read the pointer asks for. QA's cold read and the wording count catch it; the deck refuses
  only a gate2 answer (A5).
- The skill's labels and the deck's must agree; a later slice pins them together, so a drift fails the gate.
