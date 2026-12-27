# self-right: notes for the next co-pilot

Written at the pause on 2026-12-23, 23:10 UTC. Every slice but S4 is integrated.

## S4, what is left

Branch `slice/self-right-s4` at d60d1c18, on S3 (7fc38fc7), not on the current tip. Worktree `C:/Users/jrylk/Projects/pilot-slice-self-right-s4`.
Behaviours 1 to 7 are done. Behaviour 8, the live run, has not gone green: run 1 found two faults, both fixed in d60d1c18.
That commit has no review, and the gate has not run since the rebase onto S3.

Accepted by the co-pilot: the size (109 lines past the last limit), and `failedLog` giving the last 200 lines plus up to 100 lines of failures named earlier.

Next, by one fresh implementer (`L` = `C:/Users/jrylk/AppData/Local/Temp/claude/bf0d3f8195aecfc7/36022ad4-00f6-4941-80d3-bc19b0611626/scratchpad/live`):

1. A fresh `pilot:typescript-reviewer` on `git diff 289be8a6 d60d1c18`, then rebase onto `origin/feat/self-right`.
2. `node <L>/start.mjs C:/Users/jrylk/Projects/pilot-slice-self-right-s4` starts the scratch deck and prints its pid. It copies in run 1's re-run record, so the right opens at the first scan, 5 minutes in; the evidence row must say the record was copied. Do not edit the slice worktree while it runs.
3. `bash <L>/watch.sh` prints what changed; `node <L>/agent-show.mjs 2` shows the agents' steps.
4. Expect the fix push, about 23 minutes of CI, then `Self-right fixed …` in Closing reports. Record the self-right commit, the green check runs, the items posted to the user, and the shas of `hazzardrust-pilot` (cf8ba780) and `main` (58e89d9d).
5. Close draft PR #294, delete `feat/self-right-throwaway` on origin and locally, remove its worktree `<L>/../throwaway`, and stop the deck by its pid. Leave the older files in `<L>`.
6. `pilot test --as implementer --scope slice --since origin/feat/self-right` once on the final head.

To check in step 1: whether GitHub reports a timed-out job as `cancelled`. If so, the scan would leave that red alone.
Known and small: a re-run that passes one check and cancels another still writes the flaky line.

Run 1 (UTC), for behaviour 8's evidence: run 51449273256 red, last job 22:28:58; `gh run rerun --failed` asked 22:31:16 and it works on a pull request's run; re-run red 22:54:00; right opened 22:56:25; 0 items posted; both shas unchanged.

## After S4

- Re-pin `SPAWN_CEILING` and `GIT_CEILING` in `scripts/gate.mjs` from a full-run reading; S2, S3 and S11 left sums marked temporary.
- `pilot checks <tip> --wait 45` over every leg, then the principles review, bug finder, security review (the diff starts processes and changes agent configuration) and QA in one message.
- QA should see a live right's line in Tickets on both clients (S6's looks were seeded), and read "Small breaks fix themselves" in `docs/OPERATING.md` against the code.
- A docs push to `feat/self-right` cancels the CI run in progress, and `pilot checks` then reads red. Look at the run before treating it as a failure.
