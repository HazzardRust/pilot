# landing-fixes: design notes

## Answered by the user, 2026-12-24

Both are locked decisions, copied into `architecture.md` §5.

- **L1** Grilling level: Functionality (itm_6733ee181936). Technical assumptions stand, tagged `Level: technical`; only functional ones are posted.
- **L2** QA environment: copies only, a scratch deck and a throwaway repository; nothing is pushed to GitHub (itm_4e1ab16b7510).

## The 30 minute limit, sized for the pilot, then agreed by the user (itm_08146b48ddec) and planned as S5

- `deck/landing.mjs` kills the whole land child at `LANDING_TIMEOUT_MS`, 30 minutes from its start. That includes the wait for a gate slot (`takeSlot` waits without end) and up to two suite runs: main's merge, then the feature's.
- Measured from log names and end times on 2026-12-24: complete full runs of 18.8 min (01:23Z, main@58e89d9) and 15.9 min (03:41Z, the lander's gate); two on main@58e89d9 ended with no summary after 27.8 and 27.1 min. Two full runs do not fit.
- A clock per test run would touch `scripts/integrate.mjs` `runTests` (792 of 800 lines), `deck/landing.mjs` (both limits, 30 and the adopted 40) and three deck test files: 1 to 2 slices.
- Main risk: on Windows a timeout on the shell leaves the test processes running, so the run's whole tree must be stopped; and one hung landing would hold the queue for longer.

## S11, left to do (pilot, 26 December)

`slice/landing-fixes-s11` at `322e0877`, pushed, not integrated. B1 to B4 and B6 have their evidence. The review said BLOCK (1 HIGH, 3 MEDIUM, 1 LOW); all five are fixed in `322e0877`, and nobody has read those fixes yet. The full suite has not run on the final state.

The pilot's decisions, each still to be done on the slice branch:

1. **One decision record.** `scripts/adr-allocate.mjs` refuses two placeholders in one landing. Fold `docs/adr/NNNN-merge-rules.md`, L1 to L12, into `docs/adr/NNNN-landing-fixes.md`, and change the citation in `docs/adr/0229-tested-once.md` with it. `feat/merge-rules` does not land by itself.
2. **Drop the vocabulary check on a reused record** (`recordPasses`). The pilot asked for it, but `scripts/vocabulary.mjs` exempts a run's own `run.json`, so it can never refuse.
3. Then a fresh `pilot:typescript-reviewer` on `git diff fafd739e..HEAD`: a verdict on the five fixes, and by name whether any code change can pass as unchanged.
4. Then the full suite once. `daemon-replace` and `scratch-seed` have each failed once under load: rerun alone once.

Evidence lines for the trailers, as the builder reported them (B5 waits for step 4):

- Evidence: B1 test: a commit of the run's own record alone starts 0 runs at QA, integrate and land; one more file, or another feature's record, runs the tests
- Evidence: B2 test: through `main` in land-suite, 0 local runs when CI or a full local run proved the merged code; a pilot branch moved to other code runs
- Evidence: B3 test: a slice's or merge's selection, a deferred, cargo-skipped or red run never stands for the landing's full run
- Evidence: B4 test: pilot test, integrate, sync, land and Gate 1 each say `tests reused:` or `tests run:` with the reason
- Evidence: B6 read: no cap-raising code or test is left
- Review: pilot:typescript-reviewer a5312897f82253f16 0/1/3/1/0 0 0 5 0

For QA to judge: after a local red run of the same code, CI's green is not taken. QA agrees. A red run on another branch that differs only by the record cancels CI's green too, since `258334c8`.

Wrong once this lands, in the two files the user is rewriting: `agents/pilot-co-pilot.md` 53 and 58 and `agents/pilot-implementer.md` 244-251 (the `Fixes:` proofs), and `agents/pilot-implementer.md` 117 ("tests reused means this tree already passed").
