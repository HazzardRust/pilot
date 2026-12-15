---
status: proposed
date: 2026-12-09
tags: [pilot-branch, merge, out-of-run, permissions, pilot-branch-merge]
supersedes: []
superseded_by: []
paths: [agents/pilot.md, scripts/test/pilot-branch-rules.test.mjs, docs/design/pilot-branch-merge/architecture.md]
---
# Out-of-run work lands on the pilot branch by the user's merge

The pilot had no rule for work done outside any run (another session's branch, the user's own commits) that the
user asks to have on the pilot branch. In electrical-sales it pushed such a commit, opened PR #159 and, with no
landing to carry it, offered a `Blocked:` item asking the user to approve a merge the install's ask list refuses.
The missing rule, not the hook, was the defect. We decided that out-of-run work reaches the pilot branch only by a
PR the user merges with one click, or by a ticket, and that ADR 0176 L7 stands unamended.

## Decision

- **L1** No hook carve-out: `hooks/permission-refuse.js` and the ask list in `scripts/install-permissions.mjs` are
  unchanged. Rejected: a base-checked allow in the hook, which reverses never-approve and ADR 0176 L7.
- **L2** One sentence in `agents/pilot.md` "The shape of a run", beside the trivial-work rule it parallels: push the
  branch, open its PR to the pilot branch, reply with the link, that no run reviewed it, and that the merge is the
  user's (Merge pull request on that page) or a ticket. Rejected: a step skill read on a trigger the pilot may miss.
- **L3** The sentence names no merge command and no standing rule; it says the merge is the user's
  (`pilot-branch-rules.test.mjs` keeps both out of pilot prose).
- **L4** Out-of-run work lands on the pilot branch by the user's merge. ADR 0176 L7 (no merge command, no ready
  press by the pilot) stands unamended; this ADR adds a route beside it, never an exception to it.

## Consequences

- The reply names the repository's default "Merge pull request" button, so a repository set to squash squashes
  out-of-run work onto the pilot branch.
- The pilot pushes another session's branch when asked and says no run reviewed it; a ticket is the reviewed route.
- The sentence costs about 72 tokens of the pilot's always-loaded share, which stays within its 7701 pin.

Recorded in `docs/design/pilot-branch-merge/architecture.md` (§2 spec 1 to 6; §5 L1 to L4; §6 A1 to A3).
