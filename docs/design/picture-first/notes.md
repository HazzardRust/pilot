# Design notes: picture-first

State on 2026-12-23, for whoever carries this on.

- **Re-cut**: signed at 80896d21, held before building, widened to functions. New: spec 9 to 11, S8, S9, L10 to L12, A10 to A13; A8 and A9 changed. The points below up to the probes are the first plan's.
- **8b5c864a is S9's fixture**: replay it, since it added a section and removed nothing.

- **Done**: merge step (none); research and probes; the plan, 7 slice files, `brief.md`, the ADR draft.
- **Questions**: the user answered A1 to A5, each under its A‹n› in §6. A3 was overridden (L9); the pilot holds its thread, itm_f9bfa77f7e5b.
- **itm_cd6bdd602f52 (A4)**: before choosing the repository, the user wrote "okay i want the change discussed to be systematically a part of pilot deck and how it operates in building UI." Those words widened spec lines 3, 6 and 8 to every UI build with a plan, in any project.
- **Left before Gate 1**: write each answer under its A‹n›; the pilot's verdicts through `pilot verdicts`; merge the base; `pilot test --since origin/feat/deck-media` on the pilot's "go"; push; `feat/picture-first`; `deck_status`; the gate1.
- **The design worktree is untagged**: another tree was added in the same second. Its branch name still ties it to the run.
- **The Gate 1 for this run follows the old rules**, since the installed deck is older: `Fonts:`, `Colour means:`, `Reference:`. Nothing about either deck's look changes.

What the probes taught that the code does not say:

- `spawnSync` with a time limit left no browser running after 3 timeouts (process list checked).
- `--window-size` must hold the whole page: a capture is only as big as the window.
- The drawn share takes 0.1 s for a web capture and 0.5 to 0.7 s for one of Rune's, in plain JavaScript.
