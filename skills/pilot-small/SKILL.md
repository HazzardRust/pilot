---
name: pilot-small
description: The pilot's small-job steps - one builder, one separate reviewer, the user's Sign off, no lane and no plan. A step skill the pilot reads by path from its own definition; not for any other agent.
disable-model-invocation: true
metadata:
  origin: hazzard
---

# A small job

A small job starts at once, whatever else is building. It never waits for a lane and never holds one. It has no
architect, Gate 1, co-pilot, whole-feature review or QA. It still lands only on the user's Sign off.

## Is it small?

All of these, judged before an architect is spawned:

- At most 300 changed lines outside test files. Test lines are shown and do not count.
- It touches no sign-in, permissions, secrets or data that cannot be recovered. In doubt, it does.
- No open decision would change what is built. An open one is a plan: take the ticket the usual way.

Two run at once in a repository, each a builder and its reviewer, inside your `budget`. One waiting for its Sign off
does not count, until a `Not yet` sends it back.

## Steps

1. `deck_ticket small` with the ticket's `id` and `sensitive: false`. The deck refuses a third job, protected work, and
   a ticket with an open blocking question. A refusal is the answer: plan that ticket in full.
2. In the run folder `pilot plan dir <slug>` prints, write `brief.md` as for any run, and one file with the job's
   behaviours in the `vertical-slicing` grammar and its Reviewers line, which names the one reviewer `pilot reviewers <its files>` prints,
   or step 7's for agent instructions.
3. Make its worktree, `pilot worktrees add --run <slug> -b feat/<slug> <path> <pilot branch as fetched>`, and push the branch.
   Then `deck_status` with `slug`, `ticket`, `base`, that `worktree`, `branch: feat/<slug>` and one row, `S1 <title>`,
   `implementing`, `branch: feat/<slug>`. Without it the deck has no record to put the job's agents on.
4. Spawn one `pilot-implementer`. Its description names the ticket and the part, `itm_… S1 <title>`, so the deck knows
   whose agent it is. Its brief says: your worktree is `<path>`, already made, so create none; your branch is
   `feat/<slug>` itself, and nothing is merged into it; run `pilot small --ticket <id>` before you report, and send its line. It spawns its own reviewer.
5. **`NOT small`**, from that command or the deck, stops the job until the user answers. Over 300 lines: post a
   `question` on the ticket, its body with `Size: <n> lines` for the size the job will end at, its options `Keep it small`
   and `Make it a full job`, the second recommended. `Keep it small` holds up to that size, and past it you ask again.
   A protected file, or `Make it a full job`: `deck_ticket full`, and the ticket is planned from the queue's head, its
   branch kept for the plan to read.
6. Run the job yourself, or let the user try it. Something to see gets a `walkthrough` on the ticket; the rest gets the
   checks table.
7. Post the `gate2`, `pr: feat/<slug>`: the plain answer, then the table or `walkthrough`, `Security:`, and
   `Review: <verdict>, <reviewer>`. `sha` is the pushed tip. The deck measures the branch from the pilot branch to that
   commit, and checks that it saw a reviewer finish. A diff that changes
   agent instructions has `pilot:security-reviewer` as its one reviewer. The optional `Follow-up:` line is
   `pilot-qa.md`'s; most carry none.
8. The press lands it like any feature, and the lander's closing report closes the ticket. A commit pushed after
   the Sign off is refused at the landing: post a new `gate2`. `Not yet` goes back to step 4 with the user's words; the
   rework gets a fresh review, and its new `gate2` replaces the old one.

A session starting reads `small jobs: itm_…` with its lanes: `pilot state --ticket <id>` says where each stands, and
one with no live agent is taken up from there.
