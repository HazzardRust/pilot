# land-again-kept: design notes

- Root of the "no CI" refusal: GitHub starts no `pull_request` workflow while a PR has a merge conflict. PR #203's run list shows `pull_request` Gate runs up to 6a022d8a (2026-12-03 20:55Z) and only `workflow_dispatch` after, for ca948c1c, 490e48d5, 56fad11d.
- Why the record commit exists at all: `land.mjs:272` commits the deck's run.json so the record rides in the landing merge (lander L10). Keeping that is cheaper than moving it.
- Rejected: `git rerere` — replays conflict hunks only, not the lander's other edits, and still needs a commit someone accepts.
- Rejected: landing the kept resolution with its stale second parent — feat tip not in pilot, PR #N never reads merged, `comment` polls 30 s and names it still open.
- `resume`'s prepared-trial path (`mergeIntoPilot push: false`) benefits from S2 too; no test pinned for it.
