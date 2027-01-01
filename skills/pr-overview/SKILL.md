---
name: pr-overview
description: How to write the plain overview a pull request opens with - four labelled lines a business manager and a developer can both read, above the tables written for agents. Use when writing or rewriting the `## Overview` of a feature's architecture.md, or the opening of a trivial-work PR body.
---
<!-- provenance
upstream: mattpocock-skills 1.3.2 - skills/engineering/pr/SKILL.md
copyright: Copyright (c) 2026 Matt Pocock
licence: MIT - see THIRD-PARTY-NOTICES.md
adapted: three lines taken - skip all preambles and keep prose brief; use the user's domain language from GLOSSARY.md; the one-way or two-way door and blast radius, here the overview's last line; the reader is a person outside the build rather than the reviewer, so the diagram Summary (credited upstream to another author) and the Evidence section (the tables carry it) are not taken; the four labelled lines, the bounds and the banned tokens are this package's (pr-overview A2, A3, L6), as is the Pictures section (pr-screenshots L1, L2)
ledger: vendor/pr-overview.md
-->

# The PR overview

The top of every PR the pilot opens is a short overview for a person: a business manager
and a developer both read it and know what the PR is. The tables below it are for whoever
wants the detail, and stay as they are.

Where it lives: a feature's overview is the `## Overview` section of its `architecture.md`,
above `## 1`, and `pilot pr` copies it to the feature PR's top with a `Built so far: k of n
parts.` line it counts itself; you never write that line. A trivial-work PR has no artefact,
so its body opens with the same section written straight into the body.

Skip all preambles and keep prose brief.

## The four lines

```markdown
## Overview

- **What changes**: <what is different after this, in one or two sentences>.
- **Why**: <the problem it removes, as the person who had it would say it>.
- **What you'll notice**: <what a user sees, does or stops doing>.
- **Can it be undone**: <one-way or two-way door>; <who and what it affects>.
```

- **What changes** comes first because it is the line a release note reuses: its first
  sentence must stand alone.
- **Can it be undone** names the door - one-way (hard to walk back: a migration, a deleted
  file, a published name) or two-way (a revert undoes it) - and the blast radius: who and
  what it touches.
- Write what the change does, not how it was built. No file paths, no function names.

## Pictures

Consider 1 to 3 pictures when seeing the change would help the reader: a new screen, a moved
control, a plot. None is fine, and nothing asks for them. A change with nothing to see needs none.

- **Made-up example data only.** An uploaded picture is public, and closing the PR may not
  remove it, so capture a scratch deck or a demo account: never a real screen, name,
  project or path.
- **Open every picture and look at all of it before you choose it**, its edges, tabs and
  notifications too. No check can see what a picture shows; your look is the only one before
  it is published.
- Each has a caption that says what it shows: plain words for other people, 120 characters
  at most, held to the words below, with no `<`, `[`, `]` or backtick.

For a feature, put the files in a `pr-pictures` folder in the run's folder (`pilot plan dir
<slug>` prints it), with a `list.md` beside them, one line a picture in the order they show:

```markdown
![<caption>](<file name>)
```

The next update of the feature PR uploads them under the overview and keeps them there.
Change the list to change them; empty it to take them off. PNG, JPEG, GIF or WebP, 5 MB
each; one the rules refuse holds back the whole set, and the ticket says why. A run whose
plan is kept in the repository takes none.

For trivial work no rule checks the file for you: attach only regular image files you captured
yourself, no links, at most 3, 5 MB each. Name the file in the body as `![<caption>](./<file name>)`, with the
caption again under it, and add `--attach ./<file name>` to `gh pr create`. Never commit a picture.

## Bounds

- At most 150 words, the labels included.
- Sentences average at most 20 words. Split a long sentence at its `;` or `and`.

`node "${CLAUDE_PLUGIN_ROOT}/scripts/check-slices.mjs" <dir>/architecture.md` refuses an
artefact whose overview is missing, over either bound, or holds a banned token (rule
`overview-plain`); the overview passes when the check does.

## Words

- Use the user's domain language from `GLOSSARY.md` at the repository root when one exists:
  look a word up there, and use the term it names, never a word it lists under `_Avoid_`.
- Never a run's internal ids: no slice ids (`S2`), no item ids (`itm_...`), no decision ids
  (`A1`, `L3`), no ADR numbers (`ADR 0142`).
- Never a crew role name: the words after `pilot-` in `agents/pilot-*.md` (architect,
  implementer, fundamentalist, qa, ...). Say what happened, not which agent did it.
  "Pilot" itself is the product and stays.
