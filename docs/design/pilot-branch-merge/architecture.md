# pilot-branch-merge: out-of-run work lands on the pilot branch by the user's merge

Ticket `itm_6cfae47ff45a` · base `hazzardrust-pilot` (a88ebd91) · ADR NNNN-pilot-branch-merge (the landing numbers it) · ADR 0176 L7 stands

## Overview

- **What changes**: When you ask the pilot to land work done outside any run (another session's branch) on your pilot branch, it pushes the branch, opens the PR to the pilot branch, and replies with the PR's link and one instruction: press Merge pull request on that page, or say so and it becomes a ticket. It never tries to merge it itself.
- **Why**: On 2026-12-08 in electrical-sales the pilot improvised a merge of #159 in a compound command; the hook refused it and the pilot told you to "approve that item". You merged it on GitHub. No rule covered the case.
- **What you'll notice**: no `Blocked:` item for such a merge; one reply with a link and a button name. The permission hook and the install's ask list are unchanged.
- **Can it be undone**: Two-way door. One sentence in `agents/pilot.md`, one pin, one ADR.

## 1. Problem

"this stopped pilot from merging something into the pilot branch." The user asked the pilot in chat to land another session's
commit (efa1c4b, `fix/backup-alert-safe-logins`) on `pilot` in electrical-sales. The pilot pushed it, opened PR #159 and,
on green CI, ran `gh pr view 159 … && gh pr merge 159 --merge … && git fetch …`. `hooks/permission-refuse.js` refused the
prompt (a live run never waits on one) and posted blocked item `itm_2714e6171917`. The pilot's reply said "approve that
item, or merge #159 yourself". The rule the pilot lacked, not the hook, is the defect (L1).

## 2. Spec

Lines 1-3 from the user's choice on `itm_2017824578aa` (option A); line 4 is ticket line 4; 5 restates L1; 6 is implied.

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | Asked to land work from outside any run on the pilot branch, the pilot pushes its branch, opens its PR to the pilot branch, and replies with the PR link, that the merge is the user's (Merge pull request on that page) or a ticket if they want it run. practitioner: release manager — a merge onto the protected integration branch is its owner's click, handed over as a link. | Pin on `pilotProse()` "The shape of a run": 1 sentence naming work outside any run, the PR to the pilot branch, the merge as the user's, a ticket. QA look: in a live run, the request yields 1 reply with 1 PR URL, 0 merge calls, 0 `Blocked:` items. |
| 2 | The pilot never merges that PR: no pilot prose names a merge command, and no standing rule lets it merge. | `pilot-branch-rules.test.mjs`: `doesNotMatch /gh pr merge/`, `/standing rule/` stay green (0 matches); the new sentence says "you never merge it". |
| 3 | The reply names one click, never a compound command and never "approve that item". | The pinned sentence names the button; QA look: the reply holds 0 `&&` and 0 "approve". |
| 4 | Features still land by the landing push. | `pilot-branch-rules.test.mjs` green; 0 lines of `### 9. Gate 2 and ready` changed. |
| 5 | The hook and the install's ask list stay as they are (L1). | 0 lines changed in `hooks/permission-refuse.js`, `scripts/install-permissions.mjs`; `install-ask.test.mjs` green. |
| 6 | *implied* The pilot's start prompt stays inside its pin. practitioner: prompt-budget owner — measure, not guess. | `measure-prompt.test.mjs` pilot own share ≤ 7701; growth ≤ 80 tokens (7548 at design). |

Line 1 cannot mean "the pilot merges when CI is green" here: ADR 0083, 0139 and 0176 L7 reject a host merge onto the pilot branch, and the user chose A over B.

## 3. Findings

- `hooks/permission-refuse.js:74-113` `decide()`: the pilot's own prompt is refused while a run is live and posted via `postBlocked`; "the hook never approves anything" (header, line 28). Unchanged.
- `scripts/install-permissions.mjs:113`: `Bash(gh pr merge)`, `Bash(gh pr merge *)` on the ask list (A15, `install-ask.test.mjs:54`). Unchanged.
- `agents/pilot.md:190-202` "The shape of a run": features land by the landing push; trivial work is one PR the user marks ready. No sentence covers work from outside a run.
- `scripts/test/pilot-branch-rules.test.mjs:26-31`: `pilotProse()` must not match `/gh pr merge/` or `/standing rule/`; the new sentence avoids both.
- `scripts/test/lib/pilot-prose.mjs` `pilotProse()`: pilot.md plus every `skills/pilot-*` step skill; the seam every prose pin reads.
- `scripts/test/measure-prompt.test.mjs:108`: pilot own share ≤ 7701; `node scripts/measure-prompt.mjs` reads 5606 + 1942 = 7548 now, headroom 153.
- bypass-discoverable (`itm_c217c2945869`, implementing) edits `agents/pilot.md:168` (+1 clause, ≈ 14 tokens). Different line from ours (≈ 203); no textual overlap; together ≈ 7632 ≤ 7701.
- Evidence of the incident: deck thread `itm_07b5f1440a04`, blocked item `itm_2714e6171917` (repo electrical-sales, ticket `itm_f8f15091d199`); `gh pr view 159` there: base `pilot`, merged by the owner 2026-12-08 09:59:49.

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| pilot prose | `pilotProse(root?)`, `sectionOf(heading, root?)` in `scripts/test/lib/pilot-prose.mjs` | nothing: deletion test keeps it (every prose pin would re-read pilot.md and the step skills itself) | in-process |

Deepening pass: `agents/pilot.md` is a prompt, not a module with callers; `permission-refuse.js` is untouched (L1). No fold.

## 4. Ubiquitous language

- **Out-of-run work**: commits made outside any pilot run (another session, the user) that the user asks to have on the pilot branch.
- **Pilot branch**: `<login>-pilot`, where runs are cut from and land.
- **The user's merge**: the Merge pull request press on GitHub, by the user, on a PR to the pilot branch.

## 5. Locked decisions

- **L1** (user, `itm_2017824578aa`): no hook carve-out; `hooks/permission-refuse.js` and the installer's ask list unchanged. Rejected: B, a base-checked allow in the hook (reverses never-approve and ADR 0176 L7); C, close as moot.
- **L2** One sentence in `agents/pilot.md` "The shape of a run", beside the trivial-work rule it parallels. Rejected: a new step skill (a trigger sentence costs nearly as much, plus a file).
- **L3** The sentence names no merge command; it says the merge is the user's. Rejected: naming the forbidden command to forbid it (breaks `pilot-branch-rules.test.mjs:30`).
- **L4** ADR NNNN-pilot-branch-merge records that out-of-run work reaches the pilot branch by the user's merge; ADR 0176 L7 stands unamended.

## 6. Assumed decisions

- **A1** (`itm_2242e7d38f8e`) Placement in always-loaded `agents/pilot.md` costs ≈ 70 of the 153 tokens of start headroom (bypass-discoverable takes ≈ 14). Default: take it. Rejected: a step skill read on a trigger (≈ 30 tokens and a file, and a trigger the pilot may miss). Tradeoff: the next pilot.md addition may need a pin raise.
  Verdict: stands — assumed: rule kept in agents/pilot.md, itm_2242e7d38f8e had no user answer
- **A2** (`itm_0e4ed5cae840`) The reply names the "Merge pull request" button, not a merge method. Default: the repo's own default button. Rejected: "Create a merge commit" (wrong where a repo allows only squash). Tradeoff: a repo set to squash squashes out-of-run work onto the pilot branch.
  Verdict: stands — assumed: the reply names the Merge pull request button, itm_0e4ed5cae840 had no user answer
- **A3** (`itm_36cf6f2b0269`) The pilot pushes the other session's branch when asked, and the reply says no run reviewed it; a ticket is the reviewed route. Default: push and say so. Rejected: refuse to push foreign work (the user pushes by hand). Tradeoff: unreviewed code reaches a PR on the remote, by the user's ask.
  Answer: Default (the user, on `itm_36cf6f2b0269`).
  Verdict: stands — the user answered Default on itm_36cf6f2b0269: the pilot pushes another session's branch on ask and says no run reviewed it

## 7. Out of scope

- Any change to `hooks/permission-refuse.js`, `hooks/lib/blocked.js`, the ask list, or how `Blocked:` items read (bypass-discoverable owns the hint line).
- Compound-command splitting in the hook.
- Trivial-work PRs to the default branch (already the user's merge).

## 8. Slices

Width 1; longest stem 1.

| Slice | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- |
| S1 The pilot hands out-of-run work to the user's merge | 1, 2, 3, 4, 5, 6 | `agents/pilot.md`, `scripts/test/pilot-branch-rules.test.mjs`, `docs/adr/NNNN-pilot-branch-merge.md` (new) | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |

red team: attacked S1's pin against `pilot-branch-rules.test.mjs` (the sentence must not match `/gh pr merge/` or `/standing rule/`: L3), the 7701 pin with bypass-discoverable landed first (≈ 7632, holds), a textual conflict on `agents/pilot.md` with bypass-discoverable (lines 168 vs ≈ 203, none), `glossary-prose.test.mjs` (pins only glossary sentences, none), the gate's spawn ceiling (the pin spawns nothing). none found beyond L3, which the cut already carries.

## 9. Acceptance evidence

1. In a pilot session with a live run, ask in chat "land branch X on pilot": one reply with the PR link and "Merge pull request" (spec 1, 3); no `Blocked:` item on the deck (spec 1).
2. Press Merge on GitHub: the PR merges to the pilot branch; nothing in the run changed (spec 2).
3. `pilot test`: `pilot-branch-rules`, `install-ask`, `measure-prompt` green (spec 2, 4, 5, 6).
4. The ADR reads that out-of-run work lands by the user's merge and that 0176 L7 stands.

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1, 2, 3, 4, 5, 6 |
| pilot-branch-merge | planned | feat/pilot-branch-merge | – | – | S1 | 1-6 |
