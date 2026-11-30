## Overview

- **What changes**: The final design review gains a sixth principle, extensibility. Each such finding must name the future change it would make costly.
- **Why**: The user wants the review to look explicitly at whether the design supports future growth. Today it relies on habit.
- **What you'll notice**: Review reports may carry extensibility findings, each tied to a named upcoming change. Whole-system scalability stays a sign-off question.
- **Can it be undone**: Two-way door; a revert restores the old prompt. Only the review's wording and one test change.

## 1. Problem

"Can the fundamentalist ensure extensibility, as in that the architecture supports future development and scaling well. Claude is already good at it but I want it to explicitly look for this. Just some changing to the prompting."

## 2. Spec

Agreed with the user (Yes on proposal itm_e28e40ada09d).

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | `agents/pilot-fundamentalist.md` carries a sixth principle, **Extensibility**, after principle 5: whether the built design leaves the next likely change cheap (a seam where the spec's roadmap or the queue points, no closed switch a new case must edit in many places, no shape that fails at ten times the load), weighed against YAGNI. | Principle 6 present in the judgement pass; pin test reads it: at most 1 test file, matching `Extensibility`, `seam`, `YAGNI`, `ten times`. |
| 2 | Every extensibility finding names the future change it would cost. | The Report's findings-table item asks for it; pin test reads that line: 1 test, at most 1 line added. |
| 3 | Principle 5 still leaves whole-system scalability to the architect at Gate 1. | Principle 5's text unchanged: 0 removed or edited lines inside it in the diff; pin test asserts the "architect owns at Gate 1" sentence survives. |
| 4 | Every place that counts the principles agrees: the agent `description` and `README.md:92` name extensibility. | grep of both for `extensibility`: 2 hits; pin test reads the description. (Found issue, added line: both lists would otherwise say five.) |

practitioner: a senior reviewer asks "what is the next change and what does it touch", so spec 2 anchors every finding to a named change.

## 3. Findings

- `agents/pilot-fundamentalist.md:150-190` judgement pass lists five principles; principle 5 at :191 (scalability of the code path) says whole-system scalability belongs to the architect. Findings table in `## Report` item 4 (:270).
- `description` frontmatter (:3) and `README.md:92` enumerate "modularity, minimalism, readability, maintainability and scalability". No other file does (grep).
- Existing pin style: `scripts/test/fundamentalist-terms.test.mjs` using `scripts/test/lib/area-file.mjs` (`read`, `sectionOf`, `flat`, `frontmatterOf`).
- The agent file is in `agents/`: security trigger (agent configuration).

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| The fundamentalist's principle list | `## The judgement pass: principles`, numbered items; `## Report` item 4 | nothing: one prompt file, no fold | in-process (text) |

Deletion test: the principle list earns its keep (the report and weighing sections lean on it); no fold needed.

## 4. Ubiquitous language

- **Extensibility**: how cheap the next likely change is on the built design.
- **Named future change**: the concrete change an extensibility finding says would cost more than it should.

## 5. Locked decisions

None beyond the agreed spec.

## 6. Assumed decisions

- **A1** Principle 6 wording grounds in the literature (Open-Closed, Meyer; Parnas on design for change; ISO/IEC 25010 modifiability) in the file's style. Tradeoff: citations add ~3 lines; rejected: no citation (breaks the file's "grounded in the literature" rule).
  Verdict: stands — matches the file's cited style
- **A2** The README and `description` are updated (spec 4), not left saying five. Tradeoff: two more files owned; rejected: leave them stale.
  Verdict: stands — a found issue is built in the run
- **A3** Slice model Opus, not Sonnet: `agents/` hits the security trigger, so `vertical-slicing` makes it Opus.

red team: walked S1 behaviour 1 against the file; the weighing section's "symptom" rule already covers an extensibility finding (change amplification), so no edit there. Attacked: a second slice for README (shares no seam, 3 lines, rejected as a slice that tidies); the test colliding with `fundamentalist-terms.test.mjs` (disjoint file).
  Verdict: stands — the repo's own rule for agents/ decides the model and the second reviewer

## 7. Out of scope

Principle 5 text; architect's Gate 1 scalability; other agents; deck code; ADR (no structural decision).

## 8. Slices

Width 1; longest stem 1.

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | The fundamentalist judges extensibility | 1, 2, 3, 4 | `agents/pilot-fundamentalist.md`, `README.md`, `scripts/test/fundamentalist-extensibility.test.mjs` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |

## 9. Acceptance evidence

1. Read the diff: principle 6 after principle 5, principle 5 untouched.
2. `node --test scripts/test/fundamentalist-extensibility.test.mjs` green; red on the base.
3. `npm test` green.

## 10. Status table

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | feat/fundamentalist-extensibility-s1 | – | – | – | 1, 2, 3, 4 |
| feature | planned | feat/fundamentalist-extensibility | – | C:/Users/jrylk/Projects/pilot-feat-fundamentalist-extensibility | S1 | 1-4 |
