#!/usr/bin/env node
/**
 * `pilot` — the one thing a human runs by hand.
 *
 * A2 says the first Claude session that needs the deck starts it, which is the path
 * that matters. `pilot deck` exists for the other times: starting the deck before opening
 * a session. It starts the deck detached, the way a session does (`ensureDaemon`), and
 * returns once the deck answers, so closing the terminal it was typed in leaves the deck
 * up. `pilot deck --foreground` serves it in this process instead, for watching stderr
 * while debugging and stopping it with Ctrl-C.
 *
 * `pilot integrate` is the second, the pilot's one call to land a slice on its feature
 * branch (`scripts/integrate.mjs`); `pilot handoff` its one call to hand the run to a fresh
 * session (`scripts/handoff.mjs`). A dispatcher and nothing else — each subcommand is one module
 * under `deck/`, and the exit code it answers with is this process's.
 */

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

import { main as analytics } from '../deck/analytics.mjs';
import { main as audit } from '../deck/audit.mjs';
import { main as base } from '../scripts/base.mjs';
import { main as branches } from '../scripts/branches.mjs';
import { main as ghStub } from '../scripts/gh-stub.mjs';
import { main as host } from '../scripts/host-setting.mjs';
import { main as uninstall } from '../scripts/uninstall.mjs';
import { main as update } from '../scripts/update.mjs';
import { main as stopSessions } from '../deck/stop.mjs';
import { main as reach } from '../scripts/apply-reach.mjs';
import { budget } from '../deck/budget.mjs';
import { steps } from '../deck/steps-command.mjs';
import { ready } from '../deck/schedule.mjs';
import { state } from '../deck/state-command.mjs';
import { trace } from '../deck/trace.mjs';
import { ensureDaemon, isDeckUp } from '../deck/client.mjs';
import { fromLeash, startScratch, stopScratch } from '../deck/scratch.mjs';
import { fromRoot } from '../deck/spawn-root.mjs';
import { openFile, rotateSecret } from '../deck/launch.mjs';
import { openDeck, PACKAGE_ROOT, runCopy } from '../deck/open.mjs';
import { defaultGet, ensureRune, runeHost } from '../deck/rune-bin.mjs';
import { main as serveDeck } from '../deck/daemon.mjs';
import { storeDir } from '../deck/store.mjs';
import { readUsageSwitch, setUsageSwitch } from '../deck/usage-switch.mjs';
import { main as handoff } from '../scripts/handoff.mjs';
import { main as deckStatus } from '../deck/status-command.mjs';
import { main as integrate } from '../scripts/integrate.mjs';
import { main as testCli } from '../scripts/test-cli.mjs';
import { main as small } from '../scripts/small-size.mjs';
import { main as featurePr } from '../scripts/feature-pr.mjs';
import { main as land } from '../scripts/land.mjs';
import { main as landing } from '../deck/landing-wait.mjs';
import { main as checks } from '../scripts/checks-cli.mjs';
import { main as sync } from '../scripts/sync.mjs';
import { searchPathOnly } from '../scripts/pilot-branch.mjs';
import { main as worktrees } from '../scripts/worktrees.mjs';
import { main as lander } from '../scripts/lander.mjs';
import { main as plan } from '../scripts/plan-home.mjs';
import { main as planMove } from '../scripts/plan-move.mjs';
import { main as selfRight } from '../scripts/self-right.mjs';
import { main as liveRoot } from '../scripts/live-root.mjs';
import { parseVerdictMessage, writeVerdicts } from '../scripts/verdicts.mjs';
import { writeLessonReport } from '../scripts/lesson-report.mjs';
import { DECK_PORT, deckPort, deckUrl } from '../deck/server.mjs';
import { PLUGIN_VERSION } from '../deck/version.mjs';
import { main as listTickets } from '../deck/tickets.mjs';
import { look } from '../deck/look.mjs';
import { main as listProcesses, processTable } from '../deck/procs.mjs';
import { main as collectGarbage, deckPidNow, sweep } from '../deck/gc.mjs';
import { main as doctor, slugsWarning } from '../deck/doctor.mjs';
import { main as restoreStore, mainWriteBack, storePid } from '../deck/store-restore.mjs';
import { exportStore, importStore } from '../deck/store-move.mjs';
import { main as waitForReply } from '../deck/wait.mjs';
import { main as waitForFile } from '../deck/wait-for.mjs';
import { main as speed } from '../deck/speed-summary.mjs';
import { main as stoppers } from '../deck/stoppers.mjs';
import { openPilot } from '../deck/session.mjs';
import { bypassedToplevel, bypassHint, main as bypassMain, recordHint } from '../scripts/bypass.mjs';
import { logsMain } from '../scripts/logs.mjs';
import { main as pluginsMain } from '../scripts/plugins.mjs';
import { runSettings, startArgs } from '../deck/run-env.mjs';
import { readReach } from '../scripts/reach.mjs';
import { bearer } from '../hooks/lib/deck-secret.js';
import { hostPlatform } from '../hooks/lib/platform.js';
import { pushCheckEnv, pushCheckGap } from '../hooks/push-check.js';

// Before any git runs: no git this CLI spawns in a repository is one planted there (spec 7).
searchPathOnly();

// A function, not a constant: `deckUrl()` throws on a mistyped `PILOT_DECK_PORT`, and at
// module scope that would be an uncaught throw on import rather than the one clear line
// `pilot help` exists to print.
const usage = () => `pilot — the deck for piloted runs

  pilot deck     start the deck at ${deckUrl()} in the background and return; prints the
                 open file, which a browser opens to get in
  pilot deck --rotate
                 replace the deck's secret and its open file, and open the deck through it
  pilot deck --from <dir>
                 start the deck from the checkout <dir>, the one way it serves one; refuses
                 a dir without deck/daemon.mjs or its installed dependencies, naming which,
                 and a port where a deck already answers
  pilot deck --foreground
                 serve it in this terminal until Ctrl-C, for debugging
  pilot deck --scratch [--port N] [--seed-run <run.json>] [--seed-store <bundle>]
                 start an agent's own deck on a free port (or N) with its store under the
                 temp directory, never the user's, showing that run record if named;
                 --seed-store starts it on a copy of a \`pilot store export\` bundle's store,
                 checked as an import checks it, its landings in flight read interrupted;
                 its items still name the real repos, so a press there acts on them;
                 prints its url, pid, dir and open file
  pilot deck --stop <pid>
                 stop a scratch deck by the pid --scratch printed and remove its dir;
                 refuses any other pid, the user's deck included
  pilot deck --pause on|off
                 pause the running deck or resume it, as its home's Pause does: while paused
                 no lane pushes the pilot to take work; exit 1 and nothing set without a deck
  pilot start    open a pilot session in a new window (any reach); titled pilot (bypassed),
                 and said on stderr, where pilot bypass on opted the repository in; in a
                 repository that never chose, its first start names pilot bypass on, once
  pilot bypass on
                 opt this repository in: its starts run with permissions bypassed; refuses
                 (exit 2) unless typed in a terminal outside Claude Code
  pilot bypass   print on or off: whether this repository is opted in
  pilot bypass off
                 drop this repository's opt-in; its next start runs as before
  pilot bypass hint start|blocked
                 print the line naming pilot bypass on and its cost, once per repository
                 and place, or nothing where it was said or the repository chose; exit 0
  pilot logs     print the command a check may read this repository's production logs with; exit 1
                 when none is set, and then no log is read
  pilot logs set "<command>"
                 set it, one that only reads; refuses (exit 2) unless typed in a terminal
                 outside Claude Code
  pilot logs clear
                 drop it
  pilot plugins [--proposal] [--json] | --declared
                 every plugin that would load in this repository: its scopes, source and
                 skill and MCP server counts; --proposal the scoped add and drop commands;
                 --declared exits 0 when the committed settings list plugins, 1 if not; reads only
  pilot handoff [--idle] [--trailer "<line>"]...
                 the pilot's hand-off, after its deck_status: commit and push run.json in
                 the feat worktree and post the handoff item; --idle at the wait's LET GO
                 posts the idle let-go with no record, refused while a run is live
  pilot integrate [<slice-branch>] [--no-push] [--trailer "<line>"]... [--dir <worktree>]
                 in the feat/<slug> worktree (or the one --dir names): take the run's base (the default branch, feat/<N>, or pilot for a legacy run), merge the slice (if
                 named), test the selection (the tests the diff touches), push, commit run.json; refuses on the default branch
  pilot integrate --trial [--dir <worktree>]
                 in the feat/<slug> worktree, before the gate2: push the feature and try its
                 tip on pilot, merging nothing into it; prints on pilot: clean at <sha7>, the
                 sha the gate2 names, or exit 3 a conflict prepared for the lander
  pilot test [--as <role>] [--scope slice] [--since <ref>]
                 run the repository's tests (the selection since <ref>) and record the run in
                 the test ledger; a green run that covers the same code is reused:
                 tests reused: <where> <sha7> (<why>), else tests run: <why>
  pilot tools    print how pilot installs, tests and runs one test file in this repository, and the
                 setting or file each comes from; runs none of them; exit 1 outside a repository
  pilot reviewers [<file>... | --since <ref>]
                 print the one reviewer a change gets for its language and the rules folders it reads:
                 for the diff since the merge base with <ref>, or for the files named; with neither,
                 every rules folder and its reviewer; exit 1 nothing changed or an unknown <ref>
  pilot evidence --dir <abs worktree> --base <ref> --out <abs file>
                 diff coverage of the worktree's HEAD since <ref>, from the selected tests run in a
                 throwaway worktree it installs and removes; writes the result to <out>, its
                 last line evidence: done; exit 2 on a bad argument
  pilot pr --ticket <itm_id>
                 the deck's write of a run's feature PR: open the draft feat/<slug> PR on the
                 record's base, or rewrite its body (spec and slice table) and base when they
                 differ; prints one line, nothing written when GitHub already matches
  pilot base     print the ref the next run is cut from and its tip: the default branch, or
                 the feat/<N> it chains on; your pilot branch (<login>-pilot) under pilot.host none
                 or another run remote, created from the default branch's tip when origin has none
  pilot gh-stub [--dir <d>] [--powershell]
                 print the lines that put a stub gh first on PATH, answering reply.txt and logging calls.jsonl
  pilot sync
                 at a ticket's take, by hand, and first in every landing: merge origin's default
                 branch into your pilot branch in a temporary worktree, test the selection, push
                 it; prints <pilot branch> already has main@<sha7> and pushes nothing when the merge
                 would change no file; exit 1 red or failed, 3 a conflict
  pilot land [--signed <sha>]
                 in the feat/<slug> worktree: merge origin's default branch into your pilot branch first,
                 as pilot sync does (a conflict there pushes nothing and is kept in <checkout>-sync;
                 land again once it is resolved), then push the feature, move its own PR onto your pilot branch
                 (retarget #<n> to <pilot branch>), merge it into your pilot branch
                 in a temporary worktree, run the full suite (the only full run), push it (merged again once if it moved),
                 and print the release PR last, main gets pilot: #<n> or why not; exit 3 a conflict
  pilot landing <gate2-id>
                 run in the background after a gate2's Sign off: wait for the landing the
                 deck runs, print its line; exit 0 landed, 1 not, 2 no deck or no such gate2
                 (gives up after 40 minutes)
  pilot checks [<ref>] [--wait [<min>]] [--leg <os>]
                 print the CI on <ref> (default HEAD) as one check line, skipped and cancelled jobs
                 named; exit 0 green, 1 red, 4 pending, 5 none (no check, all skipped, or one
                 cancelled), 6 unread, 2 usage; --wait polls every 30 s while pending,
                 up to <min> minutes (default 20, 1..60); --leg reads only the gate (<os>) job
                 and prints "at <sha7> on <os>", a line no gate2 accepts
  pilot worktrees [prune] [--repo <dir>] [--base <ref>] [--dry-run] [--run <slug>]
                 list every worktree as main, merged-clean, merged-dirty, open or locked
                 against the fetched base (default origin/main); prune removes only the
                 merged-clean ones and their local branches, never forced; --run, only
                 run <slug>'s
  pilot worktrees prune --run <slug> --stage planned|abandoned [--repo <dir>]
                 a mid-run job end, run by the deck: planned takes the design tree once
                 feat/<slug> holds it, abandoned every tree of the run, each as remove does
  pilot worktrees remove <path> [--repo <dir>]
                 remove one worktree, its links unlinked first, and its local branch, or
                 print one line kept <state> <dir>; exit 0 removed, 1 kept, 2 usage
  pilot worktrees add --run <slug> [--repo <dir>] <git worktree add args...>
                 git worktree add, then the tree tagged to run <slug>, so a landed
                 prune --run finds it wherever it lives; git's exit, 2 usage
  pilot lander <gate2> status | diff | log | show [rev] | add <path>... | commit | gate | prune
                 the standing lander's git, run only in the worktree the deck kept for <gate2>'s
                 landing; add takes paths inside it, prune prunes the gate2's own run; exit 0
                 done, 1 refused or failed, 2 deck or id error
  pilot plan dir <slug>
                 print the folder run <slug> keeps its plan, slices and notes in, making it on
                 first use: private and never pushed, one for every clone and worktree of this
                 repository; a run planned under docs/design/ prints that folder
  pilot plan save <slug> [-m <message>]
                 save that folder and print its version, the last one when nothing changed;
                 exit 1 and nothing saved for a run under docs/design/, an empty folder or one
                 with a git repository inside it
  pilot plan move [--dry-run]
                 move finished runs' folders out of docs/design/: each is copied to its private
                 folder and read back, then one PR to your pilot branch removes them all; prints
                 each folder moved or left and why; old commits keep the files; --dry-run changes
                 nothing and prints the PR; with no host it leaves the branch for you to merge
  pilot self-right start --problem <file> [--branch <name>]
                 have an agent fix a small break on the pilot branch, or on --branch, from the
                 problem's text; it works in a worktree of its own; exit 0 opened, 1 refused, 2 usage
  pilot self-right work diff | log [path] | test [file] | save "<message>" | done | stop "<why>"
                 that agent's only commands, run only in its own worktree; done ends a fix that is too large
  pilot self-right review diff | show <path> | pass | refuse "<why>"
                 the same for the agent that reads the fix before it lands
  pilot live-root [--dir <name>]
                 print the trusted live root ~/.claude/pilot/live and whether Claude Code
                 trusts it; --dir makes a plain subdirectory there for a live check
  pilot branches prune --slug <slug> [--dry-run]
                 delete run <slug>'s merged branches: feat/ on origin, slice/ design/ fix/ qa/
                 on the run remote; names each one kept and why; --dry-run only lists
  pilot audit save <report.json>
                 keep an audit report in the deck store and print its three paths
  pilot audit spec <report.json> <id> [<id>...]
                 print the saved rows' spec text, unedited, as one ticket body; exit 1
                 naming an unknown id
  pilot audit pick <report.json> <reply-file>
                 print the ids a typed pick names, one per line; unknown ids on stderr
  pilot audit due | offered <run key>
                 whether the audit offer is due (exit 0; every 20 hand-offs) or not
                 (exit 1); record that run's audit offer
  pilot analytics <slug> [--compare]
                 print the run's tokens, tool calls and time per agent, as Markdown;
                 --compare prints its time, usage and faults beside past features instead
  pilot timings [--repo <dir>]
                 print the median minutes from a Gate 1 press to the gate2 post over this
                 directory's run records
  pilot compactions
                 the pilot's compactions beside its clears before the first one: files read again and
                 sizes after each, counted from the transcripts; from 10 on, what to do with the table
  pilot review-stats [--since <ref>] [--json]
                 per reviewer, before and after the bug finder: spawns, findings by severity,
                 confirmed, refuted, fixed, argued and tokens, from the Review: and Reviewed-by:
                 trailers joined to the calls log; exit 2 on a bad ref
  pilot verdicts <artefact>
                 with the pilot's verdict message on stdin, one A<n> Verdict: line per
                 assumed decision: write each under its A<n> in the artefact's §6, in place;
                 exit 1 naming the bad line or the ids on one side only, file unchanged
  pilot host [github|gitlab|none] [--local]
                 print the host in force (unset is github), or write it as pilot.host to
                 your global git config, --local to this repository's; exit 1 any other name
  pilot lesson-report <lesson id>
                 with a large lesson's report md on stdin: shape-check it and write it to
                 <store>/lessons/<lesson id>.md, printing the path; exit 1 naming each
                 problem, nothing written
  pilot update   update the plugin from the terminal: claude plugin marketplace update pilot,
                 then claude plugin update pilot@pilot; prints pilot <before> -> <after> or
                 pilot <v> is up to date, or, when newer code waits at the same version, both
                 commits and the commands that reinstall it; then downloads that version's Rune
                 window if it is missing. Refuses while a pilot session is open, naming each:
                 run pilot stop first; exit 1 then or on a failed call
  pilot stop [--force]
                 close each open, idle pilot session, then the deck, so that pilot update can
                 go through; one line per thing closed or left. Left alone: a session with a
                 landing, an agent or a co-pilot at work (--force closes it too), the session
                 you run it in, and the deck while a session is open, a landing is in flight
                 or an agent it started is up; exit 0 no session blocks an update, 1 one
                 does or the process list was unreadable, 2 usage
  pilot uninstall [--yes]
                 print what would be stopped, removed and left, changing nothing; --yes
                 stops the deck, removes the pilot command, its launcher and the marked PATH
                 block, names what it left, and ends naming claude plugin uninstall pilot@pilot
  pilot reach [nothing|rules|everything]
                 how much of the pilot a plain claude session carries: print the stored
                 level and the three choices, or store one and bring ~/.claude/rules, the
                 rules root, enabledPlugins and the settings' status line to it; exit 2 an
                 unknown level
  pilot logging on|off|status
                 turn every log the deck keeps on or off without a restart, or print
                 whether it is on; off keeps what is already written (pilot usage was
                 renamed to this)
  pilot tickets [--open]
                 print this repository's red queue, the live ticket first, with bodies,
                 comments and its merge decision; marks nothing read (exit 1 if no deck);
                 --open: every open ticket in any state, and each open run's PR with its files
  pilot budget [--main N] [--yellow N]
                 in the main deck's directory: set how many agents the main session and
                 the yellow lane hold, each itself included (default main 5, yellow 8),
                 or print it; warns above 13
  pilot steps [--recent]
                 print this machine's standard steps: each name, wording, parts and fixed part;
                 --recent: then the newest 200 steps given in this repository
  pilot steps set
                 add or change one step from a JSON object on stdin, {"name", "do", "see", "fixed"}:
                 a field left out keeps its value; {"name", "drop": true} brings back the shipped wording
  pilot ready --ticket <id> --slots <n>
                 print the slices the ticket's record lets start now, one per line as
                 S<n> from <feat|branch>, at most n, or none; reads the deck, writes nothing
  pilot small --ticket <id>
                 measure the small job on this branch from its diff: exit 0 it is small, 3 it
                 outgrew small or touches protected files, 1 it could not be measured
  pilot state --ticket <id>
                 print the job as the deck knows it: each part, its age and what it waits
                 for, each agent and when it stopped or was last heard, the last red check
                 and the co-pilot's note (exit 1 if no deck or no record); writes nothing
  pilot look snap <surface.json> <screen> [--mode light|dark] [--out <png>] [--at <url>] [--sign-in <file.html>]
                 capture a surface's screen, opened by its start-up route, to a PNG (default <screen>-<mode>.png);
                 sends no input, and refuses a page that did not draw. --at names a page running on
                 this machine, --sign-in a local page opened first to sign in
  pilot look pair <png> <png> [<png>] [<png>] [--out <png>]
                 join 2 to 4 captures side by side at one height, each under its file name, in one PNG of
                 at most 5 MB (default pair.png)
  pilot look apply <export.json> <surface.json>
                 lay a playground export onto the surface's token file, only the changed leaves
  pilot look shape <surface.json>
                 open the token playground in a browser on the surface's own preview page
  pilot trace <itm_id>
                 print a hand-off's or ticket's trace rows in time order, then done or
                 waiting: <next step>, <age>; reads the trace file, never the deck (exit 2 on a bad id)
  pilot status   whether a deck is running at the deck's url: its pid, its version against
                 the plugin's (stale when older), uptime and live agents by repository;
                 then deck.log's last 20 lines either way. Exit 0 with a deck, 1 without
  pilot speed [--last N]
                 where a Rune press spends its time: p50, p95 and max of each timing over
                 the speed log's last N rows (default 200), then the store's size
  pilot stoppers --from <iso> --to <iso> [--blocking]
                 the stopper ledger recounted over deck.json and its month archives, read
                 only: per kind, count, minutes, union minutes and last-24h count of the
                 events in the window; --blocking adds the Blocked and decision lines of
                 blocking questions replayed under today's default rule. Exit 2 on a bad
                 window, 1 without a deck.json
  pilot ps       list the pilot-owned node processes on this machine (deck daemons, waits,
                 \`node --test\` roots), one per line as
                 <pid> <kind> owner <pid|-> age <h:mm> <worktree|-> <orphan: why|live>
  pilot gc       stop the orphans \`pilot ps\` names, and only those, one line each as
                 stopped <pid> <kind> <worktree|-> (<why>) or could not stop <pid>: <reason>;
                 exit 0. A \`pilot wait\` is never one. --help prints its usage and any other
                 argument is refused with exit 2, and neither stops anything.
                 \`pilot land\` runs it once it has landed
  pilot store restore
                 with the deck stopped: swap the store and deck.json.bak, the backup of at
                 most an hour ago, keeping the replaced store as deck.json.replaced-<date>;
                 run it again before the deck starts to undo it
  pilot store write-back
                 with the deck stopped, before going back to a version that keeps its store
                 in deck.json: write that file from the database, which is set aside as
                 deck.db.replaced-<date>. That version refuses the store without it
  pilot store export [<file>] [--logs]
                 write the store's portable part to one bundle (default
                 pilot-store-<host>-<yyyy-mm-dd>.pilotstore here), never machine.json,
                 deck.secret, deck.pid or a backup; --logs adds the deck's logs, as written,
                 whatever they hold; threads travel as written too. Then list
                 each open run's worktree with work on no remote, and landings in flight;
                 exit 0 once written, whatever the list says
  pilot store import <bundle> [--root <name>=<path>]... [--replace] [--dry-run]
                 with the deck stopped: check the whole bundle (entry names, checksums,
                 store version, every path under a root), then write it into this
                 machine's store with a fresh machine.json; home maps to this home, a drive
                 to the same drive, any other root needs --root. Refused over a store
                 unless --replace, which keeps the old files under replaced-<date>/;
                 --dry-run prints the entries and roots and writes nothing
  pilot doctor   on Windows, whether Defender's real-time scan sits in front of the projects
                 root (the repository's parent): off, on a Dev Drive in performance mode,
                 excluded, not, or cannot tell without an administrator, and the admin step
                 if it is not; then Power: whether the deck holds its keep-awake request,
                 the power source, the lid and power-button actions and Modern Standby,
                 failing on battery or a lid that sleeps, with the setting to change;
                 then Node against package.json's engines, the deck's
                 dependency installed, the store directory writable, and gh, git and claude
                 on PATH. One row each as <pass|fail|cannot tell>  <check>: <detail>, any
                 step indented below; changes nothing; exit 1 when a row fails, else 0
  pilot doctor slug <slug>
                 whether origin, the run remote or an open PR already has feat/<slug> or
                 design/<slug>, read live: free <slug> and exit 0, else a clash line each or
                 cannot tell, and exit 1; writes nothing
  pilot doctor defender
                 the Defender row alone, its steps the exclusion first and the Dev Drive
                 as the upgrade; exit 1 when it fails, else 0
  pilot doctor defender due
                 whether the Defender advice is owed: on Windows, not yet advised, and the
                 row fails or cannot tell with real-time scanning on. Exit 0 printing the
                 two steps, else exit 1 printing not due: <not windows|pass|advised …>
  pilot doctor defender advised <install|item id>
                 record in the store that the advice was given, once per machine, so
                 \`due\` is quiet after it; exit 2 and write nothing on any other <where>
  pilot wait [--as pilot|qa|teacher|auditor|architect|problem-analyst|opportunity-analyst|explorer] [--item <id>] [--timeout <minutes>]
                 run in the background; exit the moment a user reply this kind owns
                 (default pilot) is waiting for this repository, take it, print it,
                 and exit 0 (default timeout 50 minutes)
  pilot wait-for --file <path> --match <regex> --timeout <minutes>
                 print the first line of <path> matching <regex> and exit 0, or exit 2
                 printing "timed out …" at the deadline; --timeout is required, at most 50

Any command can be given as \`pilot --dir <path> <command> …\` to run it in <path>.
\`--help\` or \`-h\` after a command prints its help and exits 0, without running it.

The deck is normally started by the first Claude session that needs it; run it by
hand when you want to watch it. Nine environment variables change how it behaves:

  PILOT_BRANCH         overrides pilot.branch, the pilot branch (default <login>-pilot; never the default branch)
  PILOT_DECK_DIR       where the deck keeps its store (default ~/.claude/pilot)
  PILOT_DECK_PORT      the port it serves on (default ${DECK_PORT}; only for tests and hand checks)
  PILOT_DECK_NO_OPEN   set it to stop the deck opening a browser when a session starts
  PILOT_DECK_NO_RUN    the deck sets it on an explorer it summons: no run registered, no reply taken; never set it yourself
  PILOT_LANDER         the deck sets it on the lander it starts: the lander's hand-off texts, no Stop hold; never set it yourself
  PILOT_SELF_RIGHT     set it to 1 on a scratch deck to let self-right start agents there; the user's deck needs nothing
  PILOT_SELF_RIGHT_AGENT  the deck sets it on a self-right's agent: its own context texts, no Stop hold; never set it yourself
  PILOT_STOP_HOLD_MS   how long the Stop hook holds for a reply (default 570000 ms; raise it with the hook timeout in hooks/hooks.json)
`;

/** The commands with a longer help of their own, each asked with `--help` alone, which runs nothing. */
const OWN_HELP = {
  plugins: () => pluginsMain(['--help'], { out: (text) => process.stdout.write(text), err: (text) => process.stderr.write(text) }),
  ready: () => ready(['--help']),
  state: () => state(['--help']),
  stop: () => stopSessions(['--help']),
};

/** The usage's blocks for one command, each its `  pilot <name>` line and the deeper lines under it; '' for none. */
function commandHelp(name) {
  let mine = false;
  const lines = usage().split('\n').filter((line) => {
    if (!line.startsWith('   ')) mine = line === `  pilot ${name}` || line.startsWith(`  pilot ${name} `);
    return mine;
  });
  return lines.map((line) => `${line}\n`).join('');
}

/** One word of a POSIX shell line: as it is when it is plain, else single-quoted with each `'` closed and escaped. */
const shellWord = (word) => (/^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`);

/**
 * `pilot start` (spec 13, L12, L15): one detached window through S9's `openPilot`, the one window
 * builder, and back to the prompt at once, holding no child. Off Windows it prints the `claude`
 * line to run instead. `deps` is `openPilot`'s, for a test's recorder and scratch home.
 *
 * First it prints the `slugs` row when it is not `pass` (two-devices spec 4): a warning on stderr, never a refusal
 * and never an exit code (A2, A4). So is a reason git would not check an agent's push here (push-check spec 11). `readView`, `git`, `hostFor` and `openPilot` are a test's stubs.
 * Then, only when stderr is a terminal (where the user typed it), the bypass hint once per repository
 * (bypass-discoverable spec 2, L3): printed, then marked told. `isTTY` is a test's stand-in for that terminal.
 */
async function start(args, { platform = hostPlatform(), home, readView, git, hostFor, openPilot: open = openPilot, isTTY = Boolean(process.stderr.isTTY), ...deps } = {}) {
  if (args.length) {
    process.stderr.write('usage: pilot start\n');
    process.exitCode = 2;
    return undefined;
  }
  const cwd = process.cwd();
  const warning = await slugsWarning({ cwd, readView, git, hostFor });
  if (warning !== null) process.stderr.write(`${warning}\n`);
  const gap = pushCheckGap(cwd, { ...process.env, ...pushCheckEnv(process.env) });
  if (gap !== null) process.stderr.write(`pilot start: agents cannot push here: ${gap}\n`);
  const hint = isTTY ? bypassHint(cwd, 'start', { home }) : null;
  if (hint !== null) {
    process.stderr.write(`pilot start: ${hint}\n`);
    recordHint(cwd, 'start', { home });
  }
  const reach = deps.reach ?? readReach({ home });
  // A bypassed start is said where the user typed it, once (bypass-opt-in spec 6); one toplevel lookup names it.
  const sayBypassed = () => {
    const top = bypassedToplevel(cwd, { home });
    if (top !== null) process.stderr.write(`pilot start: permissions bypassed in ${top}\n`);
  };
  try {
    if (platform !== 'win32') {
      // What the window's process gets (`runEnv`), as a POSIX shell line: the env first, every unsafe word single-quoted.
      const env = Object.entries(runSettings(reach.level, undefined, { home }).env).map(([name, value]) => `${name}=${shellWord(value)}`);
      console.log([...env, ...['claude', ...startArgs(reach, { home, repo: cwd })].map(shellWord)].join(' '));
      sayBypassed();
      return undefined;
    }
    const child = open(cwd, { ...deps, platform, home, reach });
    sayBypassed();
    // A spawn that fails does so after this returns; said, never thrown at a prompt already given back.
    child.on('error', (err) => {
      process.stderr.write(`pilot start: could not open the window: ${err.message}\n`);
      process.exitCode = 1;
    });
  } catch (err) {
    return refuse(`pilot start: ${err.message}\n`);
  }
  return undefined;
}

/** Has the running deck pause (`on`) or resume (`off`) through its one write, and throws unless it says it did. */
async function setDeckPause(word) {
  const response = await fetch(`${deckUrl()}/api/pause`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...bearer() },
    body: JSON.stringify({ pause: word }),
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  const { paused } = await response.json();
  if (!response.ok || paused !== (word === 'on')) throw new Error(`it answered ${response.status}`);
}

export async function run(argv, deps) {
  // `--dir <path>` first: every verb runs there, so a sub-deck reaches a sibling worktree with no
  // `cd`, which its allowlist refuses (pilot-branch L25; QA's real run, F).
  if (argv[0] === '--dir') {
    const dir = argv[1];
    if (!dir) return refuse('pilot: --dir needs a directory\n');
    try {
      if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return refuse(`pilot: --dir ${dir} is not a directory\n`);
      process.chdir(dir);
    } catch (err) {
      return refuse(`pilot: --dir ${dir}: ${err.message}\n`);
    }
    return run(argv.slice(2), deps);
  }
  const [command, flag] = argv;

  // Help never runs a command: asked before any command's own code, and before any reads stdin. The word counts up to
  // a bare `--`; gh-stub stands in for gh, whose own words come later, so there only as its first argument.
  const rest = argv.slice(1);
  const end = rest.indexOf('--');
  const words = rest.slice(0, command === 'gh-stub' ? 1 : end === -1 ? rest.length : end);
  if (words.includes('--help') || words.includes('-h')) {
    if (Object.hasOwn(OWN_HELP, command)) {
      process.exitCode = await OWN_HELP[command]();
      return undefined;
    }
    // None for a word that is no command: it falls through to "there is no such command".
    const help = commandHelp(command === 'usage' ? 'logging' : command);
    if (help) {
      process.stdout.write(help);
      return undefined;
    }
  }

  if (command === 'start') return start(argv.slice(1), deps);

  if (command === 'bypass' || command === 'logs') {
    // The process's own terminal and environment, never a caller's: only a user at a terminal opts in (spec 8, A2).
    process.exitCode = (command === 'logs' ? logsMain : bypassMain)(argv.slice(1), {
      cwd: process.cwd(),
      isTTY: Boolean(process.stdin.isTTY && process.stdout.isTTY),
      env: process.env,
      out: (text) => process.stdout.write(text),
      err: (text) => process.stderr.write(text),
    });
    return undefined;
  }

  if (command === 'plugins') {
    const io = { out: (text) => process.stdout.write(text), err: (text) => process.stderr.write(text) };
    process.exitCode = pluginsMain(argv.slice(1), io);
    return undefined;
  }

  if (command === 'deck' && flag === '--foreground') return serveDeck();

  if (command === 'deck' && flag === '--scratch') {
    const opts = {};
    for (let i = 2; i < argv.length; i += 2) opts[argv[i]] = argv[i + 1];
    const { '--port': portArg, '--seed-run': seedFile, '--seed-store': storeFile, ...extra } = opts;
    const port = Number(portArg);
    const badPort = portArg !== undefined && (!Number.isInteger(port) || port < 1 || port > 65535);
    if (argv.length % 2 || Object.keys(extra).length || badPort || seedFile === '' || storeFile === '') {
      return refuse('usage: pilot deck --scratch [--port N] [--seed-run <run.json>] [--seed-store <bundle>]\n');
    }
    try {
      const deck = await startScratch({ port: portArg === undefined ? undefined : port, seedRun: seedFile, seedStore: storeFile });
      console.log(`url ${deck.url}\npid ${deck.pid}\ndir ${deck.dir}\nopen ${deck.open}`);
    } catch (err) {
      return refuse(`pilot deck --scratch: ${err.message}\n`);
    }
    return undefined;
  }

  if (command === 'deck' && flag === '--stop') {
    const pid = Number(argv[2]);
    if (!Number.isInteger(pid) || pid < 1 || argv.length > 3) return refuse('usage: pilot deck --stop <pid>\n');
    try {
      await stopScratch(pid);
    } catch (err) {
      return refuse(`pilot deck --stop: ${err.message}\n`);
    }
    console.log(`stopped ${pid}`);
    return undefined;
  }

  if (command === 'deck' && flag === '--rotate') {
    if (argv.length > 2) return refuse('usage: pilot deck --rotate\n');
    try {
      console.log(`rotated; open ${rotateSecret()}`);
    } catch (err) {
      return refuse(`pilot deck --rotate: ${err.message}\n`);
    }
    openDeck(spawn);
    return undefined;
  }

  if (command === 'deck' && flag === '--pause') {
    const word = argv[2];
    if ((word !== 'on' && word !== 'off') || argv.length > 3) {
      process.stderr.write('usage: pilot deck --pause on|off\n');
      process.exitCode = 2;
      return undefined;
    }
    try {
      await setDeckPause(word);
    } catch {
      return refuse('the deck is not answering; the pause is not set\n');
    }
    console.log(`deck ${word === 'on' ? 'paused' : 'resumed'}`);
    return undefined;
  }

  let resolve;
  if (command === 'deck' && flag === '--from') {
    // The one opt-in to a checkout (spec 6): named on the command line, never read from the environment.
    // A usage error exits 2, unlike `refuse`'s 1, which names a dir that cannot run a deck.
    if (!argv[2] || argv[2].startsWith('-') || argv.length > 3) {
      process.stderr.write('usage: pilot deck --from <dir>\n');
      process.exitCode = 2;
      return undefined;
    }
    let target;
    try {
      target = fromRoot(argv[2]);
    } catch (err) {
      return refuse(`pilot deck --from: ${err.message}\n`);
    }
    // ensureDaemon joins a deck already up, and "The deck is up" would then claim <dir> serves it.
    if (await isDeckUp()) return refuse(`pilot deck --from: a deck already answers at ${deckUrl()}, not from ${target.root}; stop it first\n`);
    resolve = () => ({ ...target, args: fromLeash(deckPort(), process.env, process.ppid, process.cwd()) });
  }

  if (command === 'deck') {
    const up = await ensureDaemon({ resolve });
    // The path, never the URL with its key (deck-token A2): opening the file signs the browser in.
    // A deck that has just come up writes it a moment after it answers; one older than it never does.
    for (let tries = 0; up && tries < 20 && !existsSync(openFile()); tries += 1) await new Promise((r) => setTimeout(r, 100));
    // Where the Rune deck is built, or its pinned binary verifies, it is what opens (rune-deck-ui A2; prebuilt-rune L4);
    // `deps.root` is a test's package root and `deps.get` its stub. Of the deck's verbs only this one downloads (A6), and only once the deck is up.
    const state = up ? await ensureRune(deps?.root ?? PACKAGE_ROOT, runeHost(PLUGIN_VERSION, { run: deps?.run }), deps?.get ?? defaultGet) : {};
    if (state.line) process.stderr.write(`${state.line}\n`);
    const rune = state.file;
    const open = rune ? `open ${runCopy(rune)}` : existsSync(openFile()) ? `open ${openFile()}` : 'no open file: `pilot deck --rotate` writes one';
    console.log(up ? `The deck is up at ${deckUrl()}\n${open}` : `No deck answered at ${deckUrl()}`);
    process.exitCode = up ? 0 : 1;
    return undefined;
  }

  if (command === 'handoff') {
    process.exitCode = await handoff(argv.slice(1));
    return undefined;
  }

  if (command === 'integrate') {
    process.exitCode = integrate(argv.slice(1));
    return undefined;
  }

  if (command === 'test') {
    process.exitCode = testCli(argv.slice(1));
    return undefined;
  }

  if (command === 'pr') {
    process.exitCode = await featurePr(argv.slice(1));
    return undefined;
  }

  if (command === 'sync') {
    process.exitCode = sync(argv.slice(1));
    return undefined;
  }

  if (command === 'land') {
    // The deck's pid is read at the sweep, not before the landing: a deck restarted meanwhile is not an orphan.
    // `read` is the one table read clear's holder and the sweep share (landing-keeps-worktrees L4).
    process.exitCode = land(argv.slice(1), { read: processTable, gc: (read) => sweep({ userDeckPid: deckPidNow(), read }) });
    return undefined;
  }

  if (command === 'landing') {
    process.exitCode = await landing(argv.slice(1));
    return undefined;
  }

  if (command === 'checks') {
    process.exitCode = await checks(argv.slice(1));
    return undefined;
  }

  if (command === 'base') {
    process.exitCode = await base(argv.slice(1));
    return undefined;
  }

  if (command === 'gh-stub') {
    process.exitCode = ghStub(argv.slice(1));
    return undefined;
  }

  if (command === 'worktrees') {
    process.exitCode = worktrees(argv.slice(1));
    return undefined;
  }

  if (command === 'lander') {
    process.exitCode = lander(argv.slice(1));
    return undefined;
  }

  if (command === 'plan') {
    process.exitCode = argv[1] === 'move' ? planMove(argv.slice(2)) : plan(argv.slice(1));
    return undefined;
  }

  if (command === 'self-right') {
    process.exitCode = selfRight(argv.slice(1));
    return undefined;
  }

  if (command === 'live-root') {
    process.exitCode = liveRoot(argv.slice(1));
    return undefined;
  }

  if (command === 'branches') {
    process.exitCode = branches(argv.slice(1));
    return undefined;
  }

  if (command === 'audit') {
    process.exitCode = audit(argv.slice(1));
    return undefined;
  }

  if (command === 'analytics') {
    process.exitCode = analytics(argv.slice(1));
    return undefined;
  }

  if (command === 'timings') {
    const { main: timings } = await import('../scripts/timings.mjs');
    process.exitCode = timings(argv.slice(1));
    return undefined;
  }

  if (command === 'compactions') {
    const { main: compactions } = await import('../deck/compactions.mjs');
    process.exitCode = compactions(argv.slice(1));
    return undefined;
  }

  if (command === 'review-stats') {
    const { main: reviewStats } = await import('../scripts/review-stats.mjs');
    process.exitCode = reviewStats(argv.slice(1));
    return undefined;
  }

  if (command === 'reviewers') {
    const { main: reviewers } = await import('../scripts/reviewers.mjs');
    process.exitCode = await reviewers(argv.slice(1));
    return undefined;
  }

  if (command === 'tools') {
    const { main: tools } = await import('../scripts/tools-cli.mjs');
    process.exitCode = tools(argv.slice(1));
    return undefined;
  }

  if (command === 'evidence') {
    const { main: evidence } = await import('../scripts/evidence.mjs');
    process.exitCode = await evidence(argv.slice(1));
    return undefined;
  }

  if (command === 'verdicts') {
    if (argv.length !== 2 || flag.startsWith('-')) return refuse('usage: pilot verdicts <artefact> (the verdict message on stdin)\n');
    if (process.stdin.isTTY) return refuse('pilot verdicts: pipe the verdict message on stdin\n');
    let message = '';
    for await (const chunk of process.stdin.setEncoding('utf8')) message += chunk;
    try {
      const before = readFileSync(flag, 'utf8');
      const after = writeVerdicts(before, parseVerdictMessage(message));
      if (after !== before) writeFileSync(flag, after);
    } catch (err) {
      return refuse(`pilot verdicts: ${err.message}\n`);
    }
    return undefined;
  }

  if (command === 'host') {
    process.exitCode = host(argv.slice(1));
    return undefined;
  }

  if (command === 'lesson-report') {
    if (argv.length !== 2 || flag.startsWith('-')) return refuse('usage: pilot lesson-report <lesson id> (the report md on stdin)\n');
    if (process.stdin.isTTY) return refuse('pilot lesson-report: pipe the report md on stdin\n');
    let markdown = '';
    for await (const chunk of process.stdin.setEncoding('utf8')) markdown += chunk;
    try {
      console.log(writeLessonReport(flag, markdown));
    } catch (err) {
      return refuse(`pilot lesson-report: ${err.message}\n`);
    }
    return undefined;
  }

  if (command === 'update') {
    process.exitCode = await update(argv.slice(1));
    return undefined;
  }

  if (command === 'stop') {
    process.exitCode = await stopSessions(argv.slice(1));
    return undefined;
  }

  if (command === 'uninstall') {
    process.exitCode = await uninstall(argv.slice(1));
    return undefined;
  }

  if (command === 'reach') {
    process.exitCode = reach(argv.slice(1));
    return undefined;
  }

  if (command === 'usage') {
    console.error('pilot usage is now pilot logging on|off|status');
    process.exitCode = 2;
    return undefined;
  }

  if (command === 'logging') {
    const [, word, ...rest] = argv;
    if (!['on', 'off', 'status'].includes(word) || rest.length) {
      console.error('usage: pilot logging on|off|status');
      process.exitCode = 2;
      return undefined;
    }
    const { enabled } = word === 'status' ? readUsageSwitch() : setUsageSwitch(word === 'on');
    console.log(`logging ${enabled ? 'on' : 'off'}, ${storeDir()}`);
    return undefined;
  }

  if (command === 'tickets') {
    process.exitCode = await listTickets(argv.slice(1));
    return undefined;
  }

  if (command === 'steps') {
    process.exitCode = await steps(argv.slice(1));
    return undefined;
  }

  if (command === 'budget') {
    process.exitCode = await budget(argv.slice(1));
    return undefined;
  }

  if (command === 'ready') {
    process.exitCode = await ready(argv.slice(1));
    return undefined;
  }

  if (command === 'small') {
    process.exitCode = await small(argv.slice(1));
    return undefined;
  }

  if (command === 'state') {
    process.exitCode = await state(argv.slice(1));
    return undefined;
  }

  if (command === 'look') {
    process.exitCode = await look(argv.slice(1));
    return undefined;
  }

  if (command === 'trace') {
    process.exitCode = await trace(argv.slice(1));
    return undefined;
  }

  if (command === 'ps') {
    process.exitCode = await listProcesses();
    return undefined;
  }

  if (command === 'store' && flag === 'restore') {
    process.exitCode = await restoreStore(argv.slice(2));
    return undefined;
  }

  if (command === 'store' && flag === 'write-back') {
    process.exitCode = await mainWriteBack(argv.slice(2));
    return undefined;
  }

  if (command === 'store' && flag === 'export') {
    // git by argv, never a shell (portable-store S4); passed in, since a store module starts no process (ADR 0039).
    const git = (args, cwd) => {
      const run = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true, timeout: 30_000 });
      return { status: run.status, stdout: run.stdout ?? '', stderr: run.stderr || run.error?.message || '' };
    };
    process.exitCode = exportStore(argv.slice(2), { git });
    return undefined;
  }

  if (command === 'store' && flag === 'import') {
    // Asked once before the import, which stays synchronous: null is "no deck serves", anything else refuses (L7).
    // A failed ask is rethrown inside, so the "cannot tell" line keeps its reason.
    let pid;
    let failed;
    try {
      pid = await storePid();
    } catch (error) {
      failed = error;
    }
    process.exitCode = importStore(argv.slice(2), { storePid: () => { if (failed) throw failed; return pid; } });
    return undefined;
  }

  if (command === 'gc') {
    process.exitCode = await collectGarbage({ args: argv.slice(1) });
    return undefined;
  }

  if (command === 'doctor') {
    process.exitCode = await doctor({ args: argv.slice(1) });
    return undefined;
  }

  if (command === 'status') {
    if (argv.length > 1) return refuse('usage: pilot status\n');
    process.exitCode = await deckStatus();
    return undefined;
  }

  if (command === 'wait') {
    process.exitCode = await waitForReply(argv.slice(1));
    return undefined;
  }

  if (command === 'speed') {
    process.exitCode = speed(argv.slice(1), { dir: storeDir(), out: process.stdout, err: process.stderr });
    return undefined;
  }

  if (command === 'stoppers') {
    process.exitCode = stoppers(argv.slice(1), { dir: storeDir(), out: process.stdout, err: process.stderr });
    return undefined;
  }

  if (command === 'wait-for') {
    process.exitCode = await waitForFile(argv.slice(1), { out: process.stdout, err: process.stderr });
    return undefined;
  }

  if (command === '--version') {
    process.stdout.write(`${PLUGIN_VERSION}\n`);
    return undefined;
  }

  if (command === 'help' || command === '--help' || command === '-h') {
    process.stdout.write(usage());
    return undefined;
  }

  process.stderr.write(`${command ? `pilot: there is no "${command}" command\n\n` : ''}${usage()}`);
  process.exitCode = 1;
  return undefined;
}

function refuse(line) {
  process.stderr.write(line);
  process.exitCode = 1;
  return undefined;
}

// Real paths, not `argv[1]` as given: a global npm install starts this file through a
// link, and Node resolves `import.meta.url` to the file the link points at.
if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  run(process.argv.slice(2)).catch((err) => {
    console.error('pilot:', err.message);
    process.exit(1);
  });
}
