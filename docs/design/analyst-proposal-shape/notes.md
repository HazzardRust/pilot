# Design notes: analyst-proposal-shape

- Case store row itm_a2f84d1cca4f: 1129 chars, `proposal: true`, author `opportunity-analyst`; the table alone fills almost the whole 1200 cap, so overflow to the first reply is load-bearing, not optional.
- The user accepted the follow-up reply's shape ("The question: queue these 6 tickets? … T1 (biggest win): …"); ticket-making's worked example is built from it.
- Analysts are outside `questionShapeGaps`'s CHECKED set and proposals carry no `recommended`, so ADR 0119's `Research:` line never applies to a proposal body.
- pilot.md:55,92 describe proposals but are not edited: the pilot pin has 0 headroom (12805.75 measured = pin).
