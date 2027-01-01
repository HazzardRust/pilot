---
status: proposed
date: 2026-12-28
tags: [review, reviewers, languages, rules]
supersedes: []
superseded_by: []
paths: [scripts/reviewers.mjs, agents/language-reviewer.md, agents/pilot-implementer.md, agents/pilot-qa.md, skills/code-review/SKILL.md, skills/vertical-slicing/SKILL.md, skills/pilot-small/SKILL.md]
---
# One command names a slice's reviewer, and one reviewer covers every language without its own

We decided that `pilot reviewers` names the language reviewer for a set of files or a diff, that the implementer, QA, the
slice-cutting instructions and the small job all ask it, and that `pilot:language-reviewer` takes every language with no
dedicated reviewer, reading that language's folder under `rules/`. This amends ADR 0102: a slice's Reviewers line is still
written at plan time, but the language reviewer is the one the command prints for the real diff.

## Context

Pilot ships rules for ten languages with no reviewer. Their slices went to `silent-failure-hunter`, which looks only for
hidden errors. Vue, Svelte, HTML and CSS had rules and no reader either. Four prompts each described the choice in their
own words, and ADR 0180 allows no test of a prompt's words.

## Decision

- **L1** One reviewer for every other language, reading the rules folder.
- **L2** The choice is a program the prompts call, so a test can hold it.
- **L3** A new rules folder works by itself, through the `paths:` its files already carry.

## Rejected

- *An agent per language*: ten more prompts that repeat their folders, in an agent list with 28 characters to spare.
- *A table in one prompt*: no test may check it, and four places would copy it.
- *A new frontmatter field naming the reviewer*: 111 files to edit for what six lines of code say.

## Consequences

- A rules folder in which no file names a pattern fails the suite.
- A new dedicated reviewer needs one line in `scripts/reviewers.mjs`.
- A language with no rules folder is still reviewed, and the report says no language rules were read.
