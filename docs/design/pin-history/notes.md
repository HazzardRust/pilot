# pin-history design notes

- History-line counts on base e974b0a5 (pattern `(raised|lowered) (it|the \w+'s)? ?from|set (it|the \w+'s) to the measured`): measure-prompt 138, qa-preview 25, read-brief 1, read-one 1, plus the three parsers' regex literals (not comments).
- The parsers (cd-shape-wording, landing-wording, report-record-wording) are why every raise appends: each asserts pin == newest history line's measure.
- `git merge-tree --write-tree` (git ≥ 2.38) gives spec 3-4 with no worktree; exit 0 clean, 1 conflicted.
- A shared `PINS` object was weighed and rejected: git conflicts on adjacent-line edits.
