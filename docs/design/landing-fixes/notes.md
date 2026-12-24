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
