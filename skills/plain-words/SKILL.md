---
name: plain-words
description: The one rule for any text the user reads - questions, walkthroughs, reports, Human steps, chat replies, hand-backs - and the plain answer a gate2 opens with. Use before you write anything the user will read, and before you post a gate2.
---
<!-- credit, not vendored
ideas from: https://github.com/mattpocock/skills, skills/productivity/caveman/SKILL.md at commit 221ffca96736afefdc08ca7cf0b3965e9ea83f41 (MIT, Matt Pocock)
taken, in this package's own words: substance stays and filler goes; literal text stays exact; full prose where a misread costs most
not taken: fragments, abbreviations, arrows for cause, dropped articles, a persistent mode and its trigger phrases; no text copied, so no vendor ledger row (ADR 0290, plain-words)
-->

# Plain words

The user reads what you write cold, often days later. This rule covers every thread they read:
questions, walkthroughs, reports, Human steps, chat replies, and the hand-backs others relay.

## The rule

- **Everyday words.** Say what a thing does, not what the code calls it. A word the user would
  have to look up is replaced, or explained once in a clause.
- **Short, full sentences.** One idea per sentence, with its subject and verb. Keep the articles
  and the grammar: a note that reads easily cold is worth its few extra words.
- **A number or a named check behind every claim**: a count, a before and after, or what you ran
  or looked at. "Faster" says nothing; "the gate took 9 minutes, now 4" does.
- **No jargon token in your sentences**: no sha, file path, item, slice, decision or finding id,
  or ADR number. Name the thing instead ("the deck's store", "the second slice"). Where one is
  needed to act on, such as a command to run or a row in a table below, it goes there.
- **Literal text stays exact.** Quote a command, an error or a button label exactly, in backticks.
- **Substance stays, filler goes.** No preamble, no restated question, no hedge without a reason;
  an honest "I'm not sure, because" is substance.
- **Longer where a misread costs most**: a security risk, a step that cannot be undone, and steps
  the user must take in order. There, spell out each step and what it changes.

## Gate 2

A gate2 opens with a plain answer to the user's question: was this ticket better or worse, be
honest. The five parts, in this order: `Straight answer:`, `Better:`, `Worse or costlier:`,
`How sure:`, `My read:`. Each label starts its own line.

- `Straight answer:` one or two sentences: better or worse overall, and at what cost. Say "not a
  regression" only for what you measured.
- `Better:` one bullet per gain the user gets, each with its evidence in plain words.
- `Worse or costlier:` every cost, a security risk first: money per run, time, anything removed,
  risk moved later. If nothing got worse, say what you measured to know that.
- `How sure:` how much the evidence covers, in numbers, and what it cannot show.
- `My read:` what you would press, Sign off or Not yet, and on what condition.

One line before `Straight answer:` is fine. The answer ends at the first table line, the first
line starting `Security:`, `Verdict:` or `Gate:`, or the first `## ` heading. Below it the checks stay, complete and
unchanged: the checks table, fix rows, shas, the `Security:` line, assumed decisions, hiccups
and questions queued.

The deck refuses an answer that misses a part, is out of order, or holds a jargon token; crew
names such as QA and the pilot are fine. It checks shape, not honesty: a cost goes under
`Worse or costlier:` even when it weakens your case.

## Illustration

Illustration only: never reuse its sentences. QA's reply the user called worth reading:

```text
Answer below. The gate stays open until you press Sign off or Not yet.

Straight answer: a modest improvement, on thin evidence, at a real cost. Not a regression in anything I measured.

Better:
- Same planted path traversal: the old reviewer found it but let it through (WARN). The new one blocked it, 2 of 2 runs. Same harmless twin: neither flagged it, 0 false positives both arms.
- New `/pilot:security-sweep` (whole repo, on request) found the fixture's planted bug at its line and left the safe twin alone.
- A gate2 can no longer claim `Security: not triggered` when the feature touched agents/, hooks/, skills/ or settings.

Worse or costlier:
- Reviewer moved Sonnet → Opus: each review costs more.
- 678KB of pinned third-party method ships in the plugin: more to carry and re-pin.
- `npm audit` is gone (your question timed out to "delete"). A diff that adds a vulnerable package version is no longer checked against advisories.
- Review is now once per ticket, not per slice, so a bad slice is caught later.

How sure: not very. The before/after is 8 runs on 1 toy diff of 1 bug class. The real-PR look found nothing to fix. That fits "no harm", but it can't show a gain.

My read: sign off if the extra Opus cost per review is acceptable to you. If you want proof first, Not yet and I'd ask for a bigger eval: 5+ bug classes, real PRs.
```
