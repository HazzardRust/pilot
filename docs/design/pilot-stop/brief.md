# pilot-stop: a true live-run check, and `pilot stop`

Ticket brief, not a design. To be filed as one red (planning) ticket.

## The user's words

> what does it mean by "run active", because there should be no pilot process active on this computer right now

> alright that means we need 2 things, to fix the false positive, and also a pilot stop command to get it to the state of being updatable.

## Spec

1. A recorded run counts as live only while the session that registered it is still running, not whenever any process holds its PID. *A test where a run's PID is alive but belongs to a different process reads the run as ended; red on the base.*
2. `pilot update` goes through when every recorded run's session has ended, including after a reboot that handed old PIDs to other programs. *A test of `pilot update` over such a store reaches the `claude plugin` calls.*
3. A run whose session is still running is still live, and `pilot update` still refuses it. *A test with the registering process alive gets today's refusal line and no `claude` call.*
4. `pilot stop` brings this machine to the state where `pilot update` goes through. *Run with a live run recorded, then `pilot update`: it is not refused.*
5. `pilot stop` says what it stopped, and what it could not stop and why. With nothing to stop it says so and exits 0. *Tests of the printed lines and exit codes.*
6. `pilot stop` never ends a process it cannot identify as pilot's own. *A test where a recorded PID belongs to an unrelated process: that process survives.*
7. The refusal line of `pilot update` names the runs that block it and points at `pilot stop`. *A test pins the line; `pilot help` and the README list `pilot stop`.*

## Evidence (2026-12-06, installed 0.9.15)

- `pilot update` refused with `a live run is on the deck` with no pilot session open.
- `isRunning` (`deck/runs.mjs`) is `process.kill(pid, 0)`, with `EPERM` counted as alive. `isLive` asks nothing else.
- `anyLiveRun` (`scripts/update.mjs`) uses `listLiveRuns`, which applies no stale or dismissed filter, so dismissing a run does not unblock the update.
- After a reboot, three recorded run PIDs belonged to unrelated processes: `WmiPrvSE.exe`, `Spotify.exe` and `OpenConsole.exe`.

## Also reads the same check

`listLiveRuns` is read by the daemon's stall reaper, a lane switch in `deck/server-routes.mjs` and `/api/runs?live=1`; `isLive` also decides which run records a registration keeps. `isRunning` is also used by the deck leash and the gate slots. The design says which of these the identity check covers.

## Open for the grilling

- Does `pilot stop` end running pilot sessions, or only refuse and name them? If it ends them: what happens to an agent mid-slice or a landing in flight, and is a confirmation or `--force` needed?
- Does `pilot stop` also stop the deck daemon?
- How a session is identified. One option is to store the process start time at registration and compare it. It has to work on Windows, macOS and Linux, and say what a record written before the change reads as.
