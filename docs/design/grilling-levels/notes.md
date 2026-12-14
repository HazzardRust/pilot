# grilling-levels: design notes

## Spec 3's rule applied to a real run

`docs/design/verdict-pass/architecture.md` §5, L2-L10 (L1 is that run's depth), sorted by spec 3: higher-level when the answer fixes something outside one module; low-level when it sits behind one module's interface and could be swapped unnoticed.

| L | Decision | Level | Why |
|---|---|---|---|
| L2 | the check runs on the post path, beside lineage | higher | where a rule is enforced (deck refuses vs agent remembers): trust enforcement |
| L3 | verdict line syntax | higher | a contract every pilot and architect writes against |
| L4 | read at `sha` via `git cat-file`, not the worktree | low | behind `assertVerdicts`; swappable with nothing outside noticing except L5's guarantee, which is its own decision |
| L5 | fail closed on an unreadable artefact | higher | what the user sees on failure; trust enforcement |
| L6 | no A‹n› needs no verdict | higher | observable gate behaviour |
| L7 | overturned stays visible | higher | what the Gate 1 reader sees |
| L8 | which ADRs record it | low | record keeping inside the docs tree; no behaviour |
| L9 | a row kind is an area file | low | behind the audit module's interface; `audit save` unchanged either way |
| L10 | QA environment | higher | standing question, always asked |

0 "cannot tell" of 9. Functionality would have asked 6 (L2, L3, L5, L6, L7, L10) and left 3 assumed (L4, L8, L9); that run, at *forks*, asked 2.

## Why the architect, not only the pilot, applies the level

The architect posts its stashes itself (`agents/pilot-architect.md` planning relay), before the pilot's verdict pass sees them, so a filter only in the pilot's step 3 would arrive after the low-level question is already on the deck.
