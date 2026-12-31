---
status: proposed
date: 2026-12-30
tags: [deck, github, pr, security, skills]
supersedes: []
superseded_by: []
paths: [scripts/pr-pictures.mjs, scripts/feature-pr.mjs, deck/host-github.mjs, deck/pr-writes.mjs, skills/pr-overview/SKILL.md]
---
# An agent chooses a pull request's pictures, and the deck uploads them

We decided that a pull request may carry up to 3 pictures an agent chose. For a feature the agent puts them, with a caption each, in the run folder's `pr-pictures`, and the deck's next `pilot pr` uploads them with `gh pr edit --attach` and keeps them in a marked block under the overview. The deck stays the only writer of a feature pull request (ADR 0182); nothing requires a picture.

- **For a feature's pull request, one module says which files may leave the machine.** `chosenPictures` in `scripts/pr-pictures.mjs` takes only regular image files directly in that folder, read by their bytes, with no link followed. One refused file refuses the set. An approval by the user would be one more condition there. For trivial work the agent attaches its own picture, and only the skill's words hold it to those rules.
- **The host holds what was uploaded.** The block carries a hash of the captions and bytes, so a rewrite keeps the addresses and uploads nothing again. No address is stored in the run record.
- **A picture never stops the text.** An old `gh`, a failed upload, GitLab or a refused file leaves the text without pictures and one line on the ticket.

We rejected committing pictures to the repository, which keeps them for ever in its history; a separate comment, which sits below the long text; an agent uploading them itself, which is a host write from the crew; and naming them in the signed overview, which is written before a screen exists.

**Consequences**: a picture on a public repository is published once uploaded, and closing the pull request may not remove it. No check reads what a picture shows, so the rule that it holds made-up data only rests on the agent that looked at it. A run whose plan is kept in the repository takes no pictures.
