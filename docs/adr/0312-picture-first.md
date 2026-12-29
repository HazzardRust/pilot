---
status: proposed
date: 2026-12-23
tags: [ui-design, look, functions, gate1, integrate, walkthrough, security]
supersedes: []
superseded_by: []
paths: [deck/look.mjs, deck/png.mjs, deck/gate2-evidence.mjs, scripts/check-slices.mjs, scripts/functions.mjs, scripts/signed-parts.mjs, scripts/integrate.mjs, deck/lineage.mjs, skills/ui-design/SKILL.md, docs/design/picture-first/architecture.md]
---
# A screen is built from its picture and its functions, and judged beside the original

We decided that a plan which changes a screen carries a picture of each one, that the picture is a file in the
repository which the slice file names, and that the finished screen is shown to the user joined to it in one image.
The same plan lists every function of the screen it copies or changes, and nothing signed is dropped without the user.

## Context

Gate 1 asked for a `Reference:` line in words. The words stayed in the post: no plan file, slice file, builder or
walkthrough carried them (0 plan files against 44 signed Gate 1s, itm_daaa7dc2c0b1). Functions were lost too, unseen: no plan line named them, a seam
change dropped a signed field, and QA compared with the plan's own list (itm_d7568f0ae559).

## Decision

- **One picture, four stops.** The Gate 1 attaches it, the slice file names it, the implementer opens it first, and
  QA's walkthrough shows it beside the build. Each stop but the implementer's is refused without it.
- **Body lines and deck-media's files.** `Reference:` and `Differs:` name an attached file. No new `deck_post` field.
- **The difference list goes.** What still differs is one line beside each pair, so no extra question waits.
- **A running page can be photographed**, on this machine's own addresses only, with every other address shut off.
  Sign-in is a local file opened in the same throwaway profile, never a key in an address.
- **Every function has a row.** §2.2 of the plan names a slice or a reason for each, and the Gate 1 shows those left out.
- **A drop needs the user's own answer.** Until then it is built as signed. `pilot integrate` compares with the signed
  plan; a rename names its replacement and asks nobody.
- **The original is the measure.** The reviewer and QA work the reference itself, never the plan's list alone.
- **A trial comes first.** The rest is built only if the new way wins the user's blind pick and misses no listed function.

## Consequences

- This changes ADR 0210's walkthrough line `Differences: itm_…`; the rest of ADR 0210 stands.
- Pictures stay in the repository's history, so they are taken from made-up data.
- An empty picture is refused by its drawn share. A window that drew only its frame is not: someone still looks.

## Rejected

- Asking about every changed name: it stops the crew while the user is away.
- An automatic comparison of two screens as the rule for every project: each stack needs its own, and one that reads
  only the data behind a screen cannot see a lost confirm.
- A score for how close a build is, a design agent, and a new skill: weighed in the analysis.
- `--virtual-time-budget` for running pages: a page with an open event stream never finishes.
