# The deck

The deck is one daemon per machine serving a page and a JSON API over one store, plus a stdio client
each Claude session spawns. Read the modules in this order, then the rest as the work needs them.

## Start here

1. `bin/pilot.mjs`: the `pilot` command; every subcommand starts here.
2. `deck/daemon.mjs`: the process that owns the store and serves everything.
3. `deck/server.mjs`: the server's facade; the HTTP routes and the JSON API the client calls are in
   `deck/server-routes.mjs`.
4. `deck/store.mjs`: the store's facade; `readDeck` and `writeDeck` are in `deck/store-core.mjs`,
   and the database behind them in `deck/store-rows.mjs`.

## Modules

| Module | Purpose |
| --- | --- |
| `agents.mjs` | who is live in each deck, from the roster sessions declare |
| `alert-switch.mjs` | the Weekly alerts on/off switch file |
| `analytics.mjs` | `pilot analytics`: a run's tokens, tool calls, time and cost per agent |
| `archive-cache.mjs` | the archive's rows held in the view worker between opens, each kind's rebuilt only when one of its files moves |
| `archive-detail.mjs` | the read-only join of an archived item with its plan and closing report, for the detail view |
| `archive-page.mjs` | the archive page: every section's heading and count, rows only for the open ones, scanned as served |
| `archive-withheld.mjs` | shown text: a row's strings through the credential scan, memoised by string value |
| `archive-time.mjs` | the archive's one local time format, `YYYY-MM-DD HH:MM`, for every row and the view alike |
| `archive.mjs` | the archive's one read-only seam: every record kind's rows off the store files, credentials withheld |
| `audit.mjs` | the housekeeping audit report: checked, ranked, rendered, kept in the store |
| `awake.mjs` | the keep-awake hold: the in-flight rule, the per-OS holder, the tick |
| `backup-run.mjs` | the process one backup runs in |
| `backups.mjs` | the running deck's backups: at start, then hourly when the store changed, each in a process of its own so the deck keeps none of its memory (deck-in-memory A1) |
| `blocked-shape.mjs` | checks a ticketed `Blocked:` question or walkthrough is posted blocking |
| `budget.mjs` | the per-session agent split set by `pilot budget` |
| `call-log.mjs` | the call log: one row of token counts and tool names per model call, copied from the transcripts each half hour, never a prompt, reply or command (ADR 0275) |
| `chain.mjs` | hands the next open ticket to a session when a run finishes cleanly |
| `classifier-log.mjs` | the classifier log: one line per auto-mode denial, credentials withheld, newest 10,000 kept; a record, never a permission |
| `client.mjs` | the stdio MCP server each session spawns; owns no state |
| `closing-report.mjs` | writes the closing report when a landing lands: resolves the gate2, finishes its record, closes the ticket; its parts are headed `Built in 1 layer, 2 slices:` when the plan has layers (build-in-layers E6) |
| `compact-policy.mjs` | whether a pilot hand-off compacts or clears, and why: the two limits and `pilot.compaction` |
| `compactions.mjs` | `pilot compactions`: the pilot's compactions beside its clears, counted from the transcripts, and whether that comparison is due |
| `crew-handoff.mjs` | which crew-handoffs a grant or the settle closes: a ticket's open ones, those whose ticket left yellow, never over an unanswered press |
| `crew-wait.mjs` | `CREW_WAIT_MS` and `crewWaitingOf`: an open crew-handoff 10 minutes old reads `waiting <age>`, derived off the clock, never stored |
| `crew-settle.mjs` | the deck's crew-handoff closes: a `co-pilot` grant's, and the settle after every change, each traced |
| `credential.mjs` | the one credential check, `findCredential`, for every deck post, land's output and the classifier log |
| `daemon.mjs` | the deck process: starts the server over the store; holds a leash, or the idle rule on the user's deck; scans for red CI at its start and every 5 minutes (`scripts/self-right-scan.mjs`), on a scratch deck only with `PILOT_SELF_RIGHT=1` and only the branch `PILOT_SELF_RIGHT_BRANCH` names |
| `deck-draft.mjs` | `draftOf` and `settle`: the editable view `readDeck()` gives over the shared tree, copied on the first edit, and the next frozen tree made of it (deck-in-memory L3) |
| `deck-pause.mjs` | `pauseOf` and `setPause`: the user's one deck-wide pause in `deck.json`, while which no lane is refused (deck-message-events L9) |
| `deck-refusal.mjs` | `DeckRefusal`, the refusal of something the caller asked for, which every deck module throws |
| `digest.mjs` | the start's digests: each long or crew-owned open thread of a directory with a user message and nothing owed, as its header, the user's last words and a gist line; served on `/api/record` |
| `doctor-automode.mjs` | the doctor's `auto mode defaults` row: fails when a user autoMode list drops `"$defaults"`, never a write (classifier-env spec 8) |
| `doctor-bypass.mjs` | the doctor's `bypass opt-ins` row: names every repository `pilot bypass on` opted in, or `none`; always a pass, never a write (bypass-opt-in spec 7) |
| `doctor-host.mjs` | the doctor's `host` row, which questions an `origin` on another server than GitHub's, and its `install command` and `test command` rows (repo-tools spec 11) |
| `doctor.mjs` | `pilot doctor`: one row per local check, `pass`, `fail` or `cannot tell` (Defender over the projects root and its admin step, Power from `power.mjs`, Node against engines, the deck dependency, the store directory writable, `gh`, `git`, `claude` on PATH); exit 1 on a fail; reads only, bar one temp file it removes (process-gc L12, daemon-lifecycle spec 10) |
| `exit-route.mjs` | `POST /api/exit { version }`: 202 and the daemon's shutdown only for a newer caller, 409 for one not newer or while a landing runs (daemon-lifecycle L3, ADR 0156) |
| `facts.mjs` | `noteFact`, `POST /api/fact`: what a hook or a command saw (an agent started or stopped, a branch pushed, merged or refused, a check logged) written on the run record of the ticket it belongs to; git is asked off the main thread, then one read, change and write |
| `explorer-summons.mjs` | the summons: a page reply on a steps thread starts one headless `pilot-explorer` in its repo, the reply on stdin as its ask; it may run any command, common slips denied (ADR 0278, ADR 0300) |
| `exported.mjs` | reads `exported.json`, never writes it: the deck start's one notice per export (remembered in `exported-noticed.json`) and `pilot doctor`'s `exported` row (portable-store spec 10) |
| `gc.mjs` | `pilot gc`: stops each orphan `procs.mjs` names and nothing else, never a wait, a test root as a tree; one line per stop, `--help` and any other argument stop nothing, and `pilot land` runs it once landed (process-gc L11, L14; stop-dev-servers A6, A8) |
| `gate-holds.mjs` | `gateHolds`: which open questions hold a gated kind's post and which its Sign-off press and signed close, read by both (gate1-over-plain-questions L4); the deck's message about a stop, which holds neither |
| `gate-reads.mjs` | the git a gate or a closing report waits on, and the list a `Land again` reads: run off main before the post, or in place for a caller that gives `callTool` none; a post whose ticket moved meanwhile is refused (deck-never-blocks L10, L11) |
| `gate2-answer.mjs` | the gate2 plain answer: a planned gate2 opens with `ANSWER_PARTS` at line start, in order, before any table or `Security:` line, and the answer holds no jargon token (plain-words spec 1, 2) |
| `gate2-base.mjs` | the gate2 base check: refuses a gate2 whose sha does not merge clean onto pilot, local git only |
| `gate2-checks.mjs` | the gate2 checks field: where CI is configured at its sha, a gate2 carries `pilot checks <sha>`'s line, green at that sha, local git only (ci-gate spec 4) |
| `handoff-rate.mjs` | pilot hand-offs per local day and how each ended, and crew hand-offs per day and per ticket, counted from the hand-off trace alone into counts, day strings and ticket item ids, cached on the files' size and mtime (handoff-rate L2, L3, L6) |
| `gate2-evidence.mjs` | the gate2 evidence check, the same for every slice count (self-right A2): a gate2 naming no walkthrough carries the checks table and, on a plan with a surface, a `surface planned, no walkthrough:` reason line; a named walkthrough is a real one on the gate2's ticket; `walkthroughPlanGaps` refuses QA's walkthrough on a plan marked with no surface (walkthrough-surface spec 3-6); `recutGate1Gaps` refuses a re-cut ticket's gate1 without a `Changed since <sha7>:` line (never-stuck spec 15); `sizeGate1Gaps` refuses one whose `Expected size:` line is missing, unreadable or does not add up to its `sliceCount` (build-in-layers E1-E3; grammar in `scripts/plan-size.mjs`) |
| `health.mjs` | `GET /api/health`'s answer: pid, url, cursor, rss, and the plugin version and commit with when this daemon started (daemon-lifecycle spec 3, installed-commit spec 2) |
| `headless-start.mjs` | `startHeadless`: the deck's one start for a headless agent, fixed argv, brief on stdin, key variables dropped, absolute `claude` only; the explorer and the lander call it (standing-lander S1) |
| `hold-log.mjs` | `mark`, `held`, `tick`, `charged`: work that keeps the main thread over 200 ms says one line in `deck.log` naming its route, tool, timer, change or finished job (deck-never-blocks spec 3), with the time and the route of the request that waited (usage-limit-wait spec 14) |
| `host-github.mjs` | the GitHub adapter: **Host** over `gh`, and the one `gh` process start, argv only, refusing any call off its argv allowlist before a process starts (other-host spec 2, L5) |
| `host-gitlab.mjs` | the GitLab adapter: **Host** over `glab api` REST v4 on the current project's merge requests, and the one `glab` process start, argv only, refusing any call off its own allowlist before a process starts (other-host spec 4, 6, A3) |
| `host.mjs` | the host: reads `pilot.host` (unset is `github`) and hands back its **Host** adapter, or null at `none` (other-host spec 1-3) |
| `http.mjs` | `http` and `getText`: `node:http` for what the daemon loads, without the fetch client an `import` of it brings along |
| `idle.mjs` | the user's deck's idle rule: it exits after 10 minutes with no session, no landing and no request, reading the process table only when the other two hold (process-gc L2, ADR 0136) |
| `items.mjs` | the item vocabulary: kinds, fields, open or closed, whose turn |
| `items-answer.mjs` | `answeredBy`: whether a reply's owner kind answered it after the delivery |
| `items-pass.mjs` | `passRefusal`: who may pass a thread and to whom, the one copy of the pass rule; `passesTo`, whether a thread kind may go to a receiver at all (thread-transfer A1, A2) |
| `item-index.mjs` | one lookup table per frozen items array: a thread by id, the threads naming a ticket, the tickets, the live ones |
| `items-bounds.mjs` | the item vocabulary's bounds and field shapes: limits, the words the deck offers, `stepParts` |
| `land-child.mjs` | a landing's land child: its land dir, its recorded pid, and whether that pid is still the deck's land; its clock, read off main, and the steps it tells the thread |
| `lander.mjs` | `ensureLander`: the deck starts one restricted `pilot-lander` per repository while a signed gate2 is due, through `startHeadless`; restarts it on exit, stops after 3 moveless exits with one `Needs attention:` line (standing-lander S2) |
| `landing-replies.mjs` | the pilot's `Resolving` and `Land again` on a gate2 whose landing stopped on a conflict, and the check that the worktree land kept still holds |
| `landing-wait.mjs` | `pilot landing`: polls the deck until a gate2's landing settles and exits with its outcome |
| `landing.mjs` | lands the feature when a gate2 is signed: starts `pilot land` in the run's worktree and records the outcome; counts the landings running; at start, retries or reports what a restart left owed |
| `lane-ticket.mjs` | the ticket a denied agent's Blocked item is filed under, by agent type: the co-pilot's crew, QA, everyone else |
| `lanes.mjs` | a directory's main and co-pilot lanes as every surface prints them: the lane lines and the refusal of an idle main lane (ADR 0123) |
| `launch.mjs` | how a browser gets in: the 0600 open file that forwards to `GET /open?key=`, the per-port page cookie that route sets, and `pilot deck --rotate` (deck-token A2, A3) |
| `leash.mjs` | the leash a daemon that is not the user's deck holds: its pid and paths from argv, the 2 s poll that ends it, and the session's `CLAUDE_PID` (process-gc L1-L4) |
| `lineage.mjs` | the gate1 lineage check: refuses a design-docs-only post whose branch is not on pilot's lineage |
| `listen-idle.mjs` | `listenIdleOf`, the one idle rule of a repository's listener: idle, since, and the let-go time `/api/record` serves as `idle` (idle-listen L2) |
| `liveness.mjs` | whether a run's session is still there, by its pid and that process's start; in the daemon the list is read off main and the view worker is told the verdicts (deck-never-blocks L3-L5) |
| `look.mjs` | `pilot look`: reads a surface's `surface.json` and captures a screen by route with argv-started processes, a page running on this machine included, once what it loads has arrived, refusing one that did not draw; `apply` lays a playground export onto the token file |
| `machine.mjs` | `machine.json`: the store's machine-bound state (sessions, leases, switches, live tickets, landing pids) and root overrides |
| `media-attach.mjs` | `attachPaths`: an agent's `files` paths, realpath'd, allowed only under the repository's worktrees or a Claude scratchpad, secret names refused, copied in through `ingest` all or nothing; `withFiles` wraps `deck_post` and `deck_reply` in `runTool` (deck-media S3) |
| `media-lines.mjs` | `mediaLines`: a message's files as an agent reads them, an absolute path, name, type and size each, a text whole up to 4 KB or its first 20 lines in 1,500 chars, read from disk when handed over (deck-media S4) |
| `media-limits.mjs` | what the deck takes: `sniff` a kind from its first bytes, `LIMITS` per kind, owner and folder, `limitRefusal` and `recordingRefusal` sentences (§2a), `mp4Ms` from the `mvhd` box (deck-media S2); bytes the deck cannot show are the `file` kind, stored as `.pdf`, `.zip` or `.bin` (ADR 0318) |
| `media-route.mjs` | `mediaRoute`: `POST /api/media` takes an upload's bytes and `GET /media/<owner>/<file>` serves a file found from the URL alone; `filesOfForm` reads a reply's `files` ids (deck-media S1); a download-only file is always sent as an attachment (ADR 0318) |
| `media-sweep.mjs` | the media sweep in the archive pass: a closed owner keeps only its gate2's files, in `kept.json`, for 90 days; an unsent upload goes after 24 h (deck-media L5, A3, A4) |
| `media-store.mjs` | the media store: `ingest` into `<store>/media/<owner>/` through a `.part`, `openMedia` by fixed patterns, `descriptorsFor` a reply's ids, `mediaUrl` and `parseMediaUrl`, the layout's one owner (deck-media L2, L3); a download-only file is taken from the user alone (ADR 0318) |
| `memory.mjs` | each deck process's memory readings, one JSON line each |
| `notice-tally.mjs` | `noteNotice`, `noticeTally`: each change notice counted by its source, sent and unwritten (no store write since the notice before), in memory and served on `/api/health` |
| `off-main-worker.mjs` | `offMain`'s worker entry: one named function run once, its answer or refusal posted back |
| `off-main.mjs` | `offMain` runs one synchronous function on a worker thread of its own, and `readTable` the process list, one read for all who ask at once (deck-never-blocks L1, L2) |
| `one-line.mjs` | `oneLine`: text from a peer or caller made one printable line, for logs and stderr |
| `open.mjs` | opens the deck page in a browser when a run registers |
| `owed.mjs` | the threads the pilot still owes a directory: unanswered, or promised with `deck_reply`'s `promise`; served on `/api/record` |
| `part-tips.mjs` | `remoteTips`: the commit git holds for each of a run's pushed branches, read off the main thread by `facts.mjs` |
| `pause-route.mjs` | `POST /pause` from the deck's own page and `POST /api/pause` behind the bearer: the two ways to pause or resume the deck (deck-message-events spec 7) |
| `picture-run.mjs` | `startPictures`: "Get screenshots for me" on a walkthrough, taken by the testing agent waiting on it or a fresh helper with one allowed page, and the lines the deck writes from either's answer (walkthrough-pictures S1) |
| `pictures-route.mjs` | `POST /pictures` from the deck's own page only: the press on "Get screenshots for me" (walkthrough-pictures S1) |
| `pictures-state.mjs` | `picturesOf`: that button's state, read off the walkthrough alone; null for no button (walkthrough-pictures S1) |
| `pilot-state.mjs` | `pilotStateOf`: the pilot's state for a repository, read at render time from items, runs and held waits and stored nowhere, in the precedence ADR 0149 records |
| `plan-check.mjs` | `notePlanEdits`: one line on a ticket whose signed private plan changed or cannot be read, looked for at a grant, a status update and the gate2 (private-run-files L7) |
| `png.mjs` | `pngSize` and `drawnShare`: a PNG's size, and how much of it is drawn, for `look.mjs` |
| `posted-step.mjs` | `postedStep`: a hand-off's one `posted` trace row, for `deck_post` and the chain, with the token figure the deck chose (handoff-rate L4) |
| `power.mjs` | the doctor's `Power` row: per-OS reads of the power source, the lid and power-button actions and Modern Standby, never a write (stay-awake spec 4, 9) |
| `pr-writes.mjs` | `startPrWrite`: the deck write, `pilot pr --ticket <id>` spawned on a gate1 and each status of its ticket, one in flight per ticket plus one rerun, a failure one line on the ticket (deck-writes-github spec 2, 7) |
| `probe.mjs` | `probeDeck`: the one answer to who holds a url, a deck by pid and version, nothing, or not a deck (daemon-lifecycle §3) |
| `process-facts.mjs` | What the system says of a process: the TCP ports it listens on, its folder, whether Claude Code's mark is in its environment, its exact start; and `endProcesses`, the stop of one process only while it still has that start. Windows by PowerShell and `netstat`, macOS by its perl and `lsof`, Linux from `/proc` (stop-dev-servers L3, L4) |
| `procs.mjs` | `pilot ps`: the process table (one PowerShell CIM or `ps` read), the pilot-owned daemons, waits and test roots, and which are orphans and why, a wait never (process-gc L5-L6, stop-dev-servers A8) |
| `question-shape.mjs` | checks a crew question's recommended default carries a `Research:` line |
| `read.mjs` | which items a `deck_read` returns: one by id, or the newest |
| `record-answer.mjs` | `recordAnswer`: the `GET /api/record` body, every helper on the one shared snapshot (deck-store-speed L2) |
| `record-ticket.mjs` | `refuseTicketChange`: a run record keeps its ticket while that ticket is open or has a walkthrough open or a landing queued or running, so a wrong id on a live run's slug stops none of its servers (stop-dev-servers) |
| `recut.mjs` | `planDrift`: whether a signed plan still stands on `origin` (`ok`, `gone`, `moved`, `unchecked`), and `ownedFiles`, a slice file's owned paths, and `neverGranted`, the plan whose first grant checks it (never-stuck spec 13); `planChanges`, what moved in a re-cut's design dir between two shas (spec 15); `planEdits`, what changed in a private plan since its signed version (private-run-files L7); `SHA`, a plan sha's shape |
| `refusal-log.mjs` | `logRefusal`: one deck.log line per refused or failed request (400, 415, 500), `[deck] <status> <METHOD> <path>: <message>`, a 500's stack frames under it, never the query or body (daemon-lifecycle spec 2) |
| `replan.mjs` | `replanned`: `deck_ticket replan`, which moves a signed plan to a commit, and a private one to a plan version, when §2, §5 and §8 are unchanged (recut-decision L4) |
| `report-shape.mjs` | checks a closing report asks the user nothing (ADR 0148) |
| `reminders.mjs` | reminders (system-reminders): a gate2's `Follow-up:` line, the count of six finished tickets, the 60-second pass that tells the pilot one is due, and the rows both decks list |
| `run-claim.mjs` | the hand-off mod's claims and stamps: the once-only `/clear` claim, the lane's marker, the posted and reported-in stamps and the session pid |
| `run-env.mjs` | a pilot session's start: its settings and arguments (`runSettings`, `startArgs`) and environment (`runEnv`) |
| `run-compare.mjs` | `pilot analytics --compare`: a run's time, usage and faults beside past features of similar size; a command only, never the deck |
| `run-look.mjs` | the hand-off mod's look: one `Outcome` per op (`turn`, `cleared`) as a CLI the mod runs |
| `run-prune.mjs` | `startRunPrune`: `pilot worktrees prune --run <slug> --stage planned\|abandoned` spawned on `deck_status` `finished` `planned` or `abandoned…`, its lines one note on the ticket (prune-worktrees spec 2, 4) |
| `run-state.mjs` | `runState`: a run record as readable state (ages, what a part waits for, agents with no stop, the last red check, the note), the one reading behind both decks and `pilot state` |
| `run-times.mjs` | the run record's times: `gateTimesOf` (the first Sign off and gate2 post, read off the deck's items), `agentFact` (one row per agent a tool saw), `agentTimes` (typed agent rows laid beside them), `medianGate` (Gate 1 press to gate2 post) |
| `right-agents.mjs` | `ensureRightAgent`: starts one restricted agent for a self-right in its own worktree: the fixer, or the second reader, which has nothing that writes (self-right L1); a dead one gets a successor on the saved commit, a live one is adopted, one past 3 hours is stopped, 3 starts that moved nothing on stop the right; the second reader waits for the fixer to be gone and for a fresh worktree |
| `rights.mjs` | the rights: each self-right's append-only event log under `<store>/rights/<id>/`, and its fold into one state (self-right L4); `dropOldRights` removes a reported one, and a re-run's file, after 30 days, in the daily archive pass |
| `rune-bin.mjs` | which Rune deck runs: the local build, else the pinned binary `pilot deck` downloads and verifies by sha256. On Windows it has no console window: its errors and panics go to `rune.log` in the store dir (`rune/src/log.rs`), begun afresh by a start that finds it over 1 MB; a caller's pipe or file is left alone |
| `runs.mjs` | what a run is |
| `schedule.mjs` | `pilot ready`: `startable` printed; `askRecord`, a ticket's record asked of the deck |
| `scratch.mjs` | `pilot deck --scratch`: an agent's own deck on a free port, its store under the temp directory |
| `self-righter.mjs` | `tickRights`: the deck's 60 s tick that finds each self-right's next move: an agent, or a pass that makes the reader's fresh worktree, lands the fix or clears an ended right (`scripts/self-right-land.mjs`, a child), unless the deck is paused, or the closing line or case of one that ended; off on a scratch deck without `PILOT_SELF_RIGHT=1` (self-right L9) |
| `server-routes.mjs` | the HTTP routes and JSON API, and the server the daemon starts |
| `server-tools.mjs` | the server's tool layer: each deck tool as the deck performs it |
| `server-wait.mjs` | the server's waiting half: body readers, guards, the asset allowlist and the long poll |
| `server.mjs` | the server's facade: re-exports its siblings' names for every older importer |
| `session.mjs` | starts a session in a terminal window when the Start route asks |
| `slow-read.mjs` | the slow-read rule: a `deck_read` over 1 s to handle, or met with an event-loop delay over 1 s, says one line in `deck.log` |
| `slug-clash.mjs` | whether origin, the run remote or an open review already holds a slug's `feat/` or `design/` branch, read live |
| `small.mjs` | what a small job is: its numbers (`SMALL`), the file names that are never small, and what its gate2 owes |
| `spawn-root.mjs` | which root a client spawns the daemon from and its version: the installed plugin for a checkout on 4321, else its own root (ADR 0165) |
| `speed-summary.mjs` | `pilot speed`: reads Rune's speed log (`rune-speed.1.jsonl` then `rune-speed.jsonl`) and prints nearest-rank p50, p95 and max per timing, numbers only |
| `standard-steps.mjs` | the machine's one list of steps the user is often given: the shipped five with the store's changes on top, a named step written out as it is posted, a free-worded one refused (standard-steps L3) |
| `run-program.mjs` | `runProgram`: a short program run to its end through `startProgram`, its output gathered, for telemetry's and the re-cut check's git and the backup |
| `agent-ending.mjs` | how an agent the deck started ended, read from its own output's file; the 15-minute wait of all of them after the usage limit refused one (usage-limit-wait L1, L4) |
| `starter.mjs` | `startProgram`: the one way the deck starts a program, on one long-lived helper thread, so no page waits for the start; the pid comes with `spawn`, a lost thread's programs are watched by pid (usage-limit-wait L5) |
| `starter-worker.mjs` | the helper thread: starts what `starter.mjs` asks for and tells its pid, output, errors and end |
| `run-host.mjs` | `startHost`: a Run card's command started through the host for this system, its end and output reported, and a stop that says whether it was confirmed (run-from-deck A6, A8); the Windows host is `run-host.ps1` |
| `run-host-posix.mjs` | the macOS and Linux host: leads a process group, starts the command in it, and ends the group when the command ends or the deck's socket closes |
| `run-programs.mjs` | `programFor`: the full path and arguments of the program a Run card names, or a refusal; `argumentsFor` puts the command in as that program takes it (run-from-deck A10) |
| `run-post.mjs` | a Run card's checks at post (`runFields`), its fingerprint (`printOf`), and what both decks draw of it (`runCard`) |
| `run-command.mjs` | `pressRun`, `stopRun`, how a run ends and is told once, and `loseRuns` at a deck's start (run-from-deck spec 2, 4, 6, 10) |
| `run-rights.mjs` | `isProtected`: whether a marked Run card's program may have administrator rights; `windowsAsks`: whether this computer asks first (run-from-deck spec 13) |
| `run-route.mjs` | `POST /run` and `POST /run/stop`, from the deck's own page only, and the headers that keep every page out of a frame (run-from-deck spec 5, 11) |
| `steps-command.mjs` | `pilot steps [--recent]` prints the list, `pilot steps set` changes one step from a JSON object on stdin |
| `steps-route.mjs` | `/api/steps`: GET the list and a repository's recent steps, POST one change, refused with an `Origin` |
| `step-route.mjs` | `POST /step`: the user's tick on one human step, behind the trusted-origin check; a 303 back to `back` or the thread (fewest-user-steps L5) |
| `step-shell.mjs` | where a wizard's or a report's command steps run: a command step without a `dir` is refused, and a missing `shell` is the daemon's platform default (walkthrough-surface spec 9) |
| `stop.mjs` | `pilot stop`: which sessions are open, which are at work, what may be ended on proof and in which order, the lines and the exit code (stop-command); `openSessions` also names them in `pilot update`'s refusal |
| `stop-message.mjs` | the one message when every queued ticket waits on the user: posted 20 minutes into the stop, closed once a co-pilot is granted |
| `stopper-kinds.mjs` | the stopper kinds C1-C9 and `ledgerRows`: each kind's events, filtered on one event time in the window, with summed minutes, per-ticket union minutes and the last-24h count |
| `stopper-logs.mjs` | the log stopper kinds C4-C8 and `readLogs`, which `stoppers.mjs` calls once to read each log in the store dir with its rotation (`classifier.log`, `tests/ledger.jsonl`, `handoff-trace.jsonl(.old)`, `wrapper.log(.old)`), names a missing file, and counts the lines it could not read; times, verdicts, minutes and ids only |
| `stoppers.mjs` | `pilot stoppers --from <iso> --to <iso> [--blocking]`: the stopper ledger recounted read-only over `storeItems` (deck.json and the month archives), numbers and fixed labels only |
| `stoppers-blocking.mjs` | `blockingReplay`: `--blocking`'s replay of answered blocking questions as if posted plain, under `store-defaults`' own `defaultable` and `DEFAULT_MS`, split `Blocked` and `decision` |
| `sqlite.mjs` | the one import of `node:sqlite`: `openDatabase(file, { readOnly })`, and `exclusively(file, use)`, a lock between processes that a killed one does not keep, with SQLite's own ExperimentalWarning on Node 22 held back (deck-in-memory S8) |
| `stale-save.mjs` | `StaleSave`: the refusal of a save made from a deck that has been saved since (deck-in-memory L9) |
| `startable.mjs` | `startable`: which slices of a run's record may start now, and from which tip; also why a part waits |
| `state-command.mjs` | `pilot state --ticket <id>`: `runState` printed |
| `stalled-waits.mjs` | the daemon's 5-minute scan: an unbounded wait shell past 50 minutes under a live run's `claude` is stopped through `gc`, and the run's repository told (wait-deadlines S3) |
| `stash.mjs` | the stash seam: which held tickets the yield timers stash (`stashesDue`), the stash itself (`fireStash`), and the answer that resumes one and tells the pilot `Resumed <id>` (`resumeIn`) (stuck-stash S2) |
| `status-command.mjs` | `pilot status`: the deck's url, pid, version against the plugin's, uptime, live agents, and deck.log's last 20 lines; reads only (daemon-lifecycle spec 8, 9) |
| `status.mjs` | the slice table and its Yours column |
| `store-archive.mjs` | the store's month archive: closed items over 30 days old moved to `deck.archive-YYYY-MM.json`, read back by id |
| `store-back.mjs` | the database written back as `deck.json` and `machine.json`: by hand for the previous version, and as the backup `deck.json.bak` (deck-in-memory A1, A4) |
| `store-bundle.mjs` | the bundle: the allowlisted portable part of a store as one gzipped JSON document with a manifest |
| `store-codec.mjs` | stored paths: every structured path in the store as `@<root>/<rel>` against this machine's roots |
| `store-core.mjs` | the store's core: `readDeck` and `writeDeck`, the refusals and validators, added decks |
| `store-defaults.mjs` | a plain question's default, taken by the deck at 20 minutes; re-exported by `store-items.mjs` |
| `store-dir.mjs` | where the deck keeps its files, loadable without the store |
| `store-gone.mjs` | what an imported store keeps of the old machine: its landings in flight read interrupted, and each missing worktree gets a printed rebuild line |
| `store-items.mjs` | the store's items: posting, replies, the gates, resolving, reopening and closing |
| `store-landers.mjs` | the standing lander's record per repository in the store: pid, start, last move, moveless exits (standing-lander S2, A4) |
| `store-move.mjs` | `pilot store export`: the bundle written, `exported.json` marked, and work on no remote listed |
| `store-read-as.mjs` | `readAs`: what a read makes of a thread an older deck stored, without a version bump |
| `store-recovery.mjs` | reads `deck.json.bak` as a deck, sets a file aside under a dated name, and recovers a corrupt `deck.json` from its backup |
| `store-restore.mjs` | `pilot store restore`, the backup swapped in by hand, and `pilot store write-back`: refused while a deck serves the store on any port |
| `store-steps.mjs` | a ticket's human steps: the steps thread's one writer, the user's Done, and the ticket's one close the report shares |
| `store-stage.mjs` | a ticket entering a stage: its state, its place in that stage's queue, and its first green entry |
| `store-tickets.mjs` | the store's ticket queue: moving, taking and merging tickets, the lane switches |
| `store-runs.mjs` | the store's reads and delivery, runs, co-pilot, budget, threads, slices and records |
| `store-snapshot.mjs` | the store's tree the view and the parked waits share, deep-frozen, and the key that changes with every save |
| `store-file.mjs` | a real `deck.json` of any version: read, recovered from its backup, upgraded in memory |
| `store-rows.mjs` | the deck as rows of `deck.db`: a save writes the changed rows in one transaction, a load gives the tree back (deck-in-memory L1, L4) |
| `store-small.mjs` | `startSmall` and `makeFull`: a red ticket into the `small` state, outside every lane, and back to planning |
| `store-takeover.mjs` | moves a real `deck.json` into the database and leaves the marker in its place; recovers a missing or damaged database from the backup (deck-in-memory L5-L7) |
| `store-text.mjs` | the store's one door for everything outside it: its text, its change key and its size, never a write |
| `store-tree.mjs` | the one frozen tree this process holds of the store: replaced by each save, brought up to date from the rows newer than it, read whole again only when a hand puts a file there (deck-in-memory L1, L3) |
| `store.mjs` | the store's public functions, called only inside the daemon |
| `tab-names.mjs` | what each tab is called: its repository's name, plus only what a clash needs |
| `tabs.mjs` | which runs the deck holds and which is on screen |
| `ticket-servers.mjs` | `tickServers`: the deck's 60 s pass that stops the dev servers agents left in the worktrees of a ticket that landed, was closed, parked or paused, on four proofs, and says so on the ticket in one line; off on a scratch deck without `PILOT_STOP_SERVERS=1` (stop-dev-servers) |
| `ticket-shape.mjs` | checks a ticket body is in ticket-making's shape |
| `tickets.mjs` | `pilot tickets`: the red queue a merge is judged from |
| `telemetry.mjs` | the half-hourly usage log |
| `testUtils.mjs` | what the deck's tests stand a deck up from |
| `tools.mjs` | the three tools a session may call, and where the deck lives |
| `trace.mjs` | `pilot trace`: a hand-off's trace rows in time order, then what it waits on |
| `transcripts.mjs` | the one transcript reader behind usage and analytics |
| `ui/markdown.mjs` | escaping, link schemes and the whitelisted markdown renderer |
| `ui/render-cards.mjs` | the cards, previews and run list |
| `ui/render-parts.mjs` | the thread parts, forms and per-kind renderers |
| `ui/render-media.mjs` | `renderFiles`: a message's files from their descriptors, an image inline and lazy, opened in front of the page (deck-media S1, S16); a text file's source in a tab with a download beside it; a download-only file as a download (ADR 0318) |
| `ui/render-strip.mjs` | the status table, git graph and tab strip with its forms |
| `ui/render-rail.mjs` | the ticket rows and queue, reports, agents, notices, chat and usage |
| `ui/render-run.mjs` | a Run card's command, notes, Run or Stop, and output, on the card and the thread |
| `ui/render-pages.mjs` | the day sections, the queue, and the home, deck and thread pages |
| `ui/render.mjs` | the facade over the render siblings |
| `usage-switch.mjs` | the logging on/off switch file |
| `usage.mjs` | how much of the context, five-hour and weekly allowance is gone |
| `version.mjs` | `PLUGIN_VERSION`, read once from package.json, `isOlder`, `isVersion` and `ENGINES`; the only package.json read in the deck (daemon-lifecycle spec 3). `installedCommit`, `PLUGIN_COMMIT`, `isCommit` and `versionLabel`: the commit this copy was installed from, off Claude Code's install record (installed-commit spec 1-3) |
| `view-pool.mjs` | the view pool: `viewJson` and `viewReply` build `GET /api/view` on one worker thread, with the roster taken on main per job (deck-view-worker L1-L4) |
| `view-worker.mjs` | the view pool's worker entry: a view request in, the view as JSON text out |
| `wait-for.mjs` | `pilot wait-for`: a wait on a file for a matching line that ends by itself at a required deadline |
| `wait.mjs` | `pilot wait`: what wakes an idle agent |
| `waiting.mjs` | which tickets wait on the user and on which thread, what a ticket starts after, and when a stop is due its message |
| `walkthrough-shape.mjs` | checks a QA walkthrough is a look, not a script |
| `work.mjs` | the gates the pilot has signed in a directory since its last hand-off, for the guard's advice; served on `/api/record` |
| `write-line.mjs` | `writeTurn`, `startTurns`, `tellPagesOf`: every request with a body, `deck_read` and `deck_wait` included, each write and each step of a landing takes a pass of the loop of its own, in the order asked, and the start's own writes come behind the requests in line; pages go on, and are told once of what a line of writes changed, within 250 ms (deck-never-blocks S15, S17, S18) |
