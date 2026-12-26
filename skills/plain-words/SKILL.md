---
name: plain-words
description: The one rule for any text the user reads - questions, walkthroughs, reports, Human steps, chat replies, hand-backs - and the plain answer a gate2 opens with. Use before you write anything the user will read, and before you post a gate2.
---
<!-- credit, not vendored
ideas from: https://github.com/mattpocock/skills, skills/productivity/caveman/SKILL.md at commit 221ffca96736afefdc08ca7cf0b3965e9ea83f41 (MIT, Matt Pocock)
taken, in this package's own words: substance stays and filler goes; literal text stays exact; full prose where a misread costs most
no text copied, so no vendor ledger row (ADR 0290, plain-words)
-->

# Plain words

**The goal:** the user understands it on one cold read, days later, and can act on it.

## The rule

- **Everyday words** in short, full sentences, one idea each. Say what a thing does, not what the code calls it.
- **A number or a named check behind every claim**: "the gate took 9 minutes, now 4", not "faster".
- **No jargon token in your sentences**: no sha, file path, item, slice, decision or finding id, or ADR number. Name the
  thing; put an id they need in a table or a command.
- **Literal text stays exact**: a command, an error or a button label, in backticks.
- **No filler**: no preamble, no restated question. "I'm not sure, because" is substance.
- **Longer where a misread costs most**: a security risk, a step that cannot be undone, steps done in order.

## Gate 2

A gate2 opens with an honest answer to "was this ticket better or worse?", in these five parts, in this order, each label
starting its own line:

- `Straight answer:` better or worse overall, and at what cost. "Not a regression" only for what you measured.
- `Better:` one bullet per gain the user gets, with its evidence.
- `Worse or costlier:` every cost, a security risk first, even when it weakens your case. If nothing got worse, say what
  you measured to know that.
- `How sure:` how much the evidence covers, in numbers, and what it cannot show.
- `My read:` Sign off or Not yet, and on what condition.

The answer ends at the first table line, `## ` heading, or line starting `Security:`, `Verdict:` or `Gate:`. The checks
go below it, complete. The deck refuses a missing part or a jargon token above it.
