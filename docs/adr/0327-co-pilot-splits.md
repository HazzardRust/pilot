---
status: proposed
date: 2026-12-31
tags: [pilot, slices, co-pilot, integrate, gate]
supersedes: []
superseded_by: []
paths: [scripts/signed-parts.mjs, scripts/integrate.mjs, deck/gate-reads.mjs, agents/pilot-co-pilot.md, skills/pilot-slices/SKILL.md]
---
# The co-pilot may change the split, and nothing signed is lost

The architect's split was drawn before any code existed and bound the co-pilot, which the user found inefficient and uncreative. We decided that a plan's split is advice: the co-pilot cuts or joins parts during the build without asking and records why, while the spec, the locked decisions and every signed behaviour stay fixed. The plan's §8 stays as signed, and the run record's rows with their slice files are the current split, so a new split never costs a new sign-off when the base drifts. Every signed behaviour, interface name and function must stand in some current part, checked over the whole plan at each `pilot integrate` and again at the Gate 2 post, since a part dropped after the last merge meets no other check. We rejected letting the co-pilot edit §8, which `deck_ticket replan` refuses, and keeping a `Moved:` line per name, which taxed every cut and still missed a part that was dropped whole. This amends ADR 0304, where a part was never cut again, and ADR 0312, whose check read one part at a time.

**Consequences**: an interface name dropped from one part goes unseen when another part has the same name.
