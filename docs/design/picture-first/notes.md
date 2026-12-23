# Design notes: picture-first

State on 2026-12-23, for whoever carries this on.

- **Done**: merge step (none); research and probes; the plan, 7 slice files, `brief.md`, the ADR draft.
- **Open questions**, all on itm_54f03933ff50: itm_a5d5771fe48e (A1), itm_8565ee399c1e (A2), itm_f9bfa77f7e5b (A3), itm_1522ae4800b1 (A5).
- **itm_cd6bdd602f52 (A4)**: the user answered in their own words and picked neither option: "okay i want the change discussed to be systematically a part of pilot deck and how it operates in building UI." The pilot holds the thread. A4 is listed as assumed at Gate 1, never as the user's answer. The same words widened spec lines 3, 6 and 8 to every UI build with a plan, in any project.
- **Left before Gate 1**: write each answer under its A‹n›; the pilot's verdicts through `pilot verdicts`; merge the base; `pilot test --since origin/feat/deck-media` on the pilot's "go"; push; `feat/picture-first`; `deck_status`; the gate1.
- **The design worktree is untagged**: another tree was added in the same second. Its branch name still ties it to the run.
- **The Gate 1 for this run follows the old rules**, since the installed deck is older: `Fonts:`, `Colour means:`, `Reference:`. Nothing about either deck's look changes.

What the probes taught that the code does not say:

- `spawnSync` with a time limit left no browser running after 3 timeouts (process list checked).
- `--window-size` must hold the whole page: a capture is only as big as the window.
- The drawn share takes 0.1 s for a web capture and 0.5 to 0.7 s for one of Rune's, in plain JavaScript.
