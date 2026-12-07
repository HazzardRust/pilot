# Design notes: smaller-start-prompt

- 2026-12-06 resume: base moved c6f33380 -> d4e27341 (reports-out-of-start, guard-real-tokens, 0.9.16, 0.9.17), merged at cd510754 (the wip was already pushed, so merge, not rebase). pilot.md +15 lines, first-turn and closing-report paragraphs only; L6 still holds.
- The deck's "21 slices" on the ticket is its `sliceCount` estimate (deck item field), not this cut; step 4's `deck_status` sets the rows.
- A1 resolved by the pilot as "Locked at your press: 60k chars"; now L14. The plan still lands near 48k because ticket line 2 (step skills) is the user's own spec; the pin position is A8.
- L13's rule was pressed 7 min after the user's "needs nuance" comment, with no borderline cases worked; `itm_cd9a9eab23b8` puts 7 cases to the user before S13 is designed.
- Artefact plus slices is ~740 lines; the caps (300 and 60 per file) hold, so no trim.
