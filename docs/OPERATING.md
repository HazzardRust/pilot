# Operating the pilot

What a person needs once the plugin is installed. It is written for you, not for an installing
session: nothing here is an install step, and some of it runs as administrator.

## Starting a run by hand

`pilot start` (or the deck's Start) opens a pilot session in a new window. The hand-off mod
types the `/clear` of a context hand-off for you, and the fresh session's first prompt after it,
so the run resumes with nobody at the keyboard. A `claude` you start yourself carries only what
your reach says (`pilot reach` prints it, and `pilot reach <level>` changes it); below
`everything` it has no pilot in it at all. `pilot deck` starts the deck in
the background and returns, so closing that terminal leaves it running;
`pilot deck --foreground` serves it in the terminal instead, for watching it.

## Commands under the hood

A run needs only `pilot start`; the rest is what the agents call under it. Who runs each, and when:

| Command | Who runs it | When |
| --- | --- | --- |
| `pilot start` | you | once, to start a run |
| `pilot wait` | every agent that owns a thread | in the background, to hear your reply |
| `pilot tickets` | the architect | at a run's start, to read the red queue |
| `pilot ready` | the co-pilot | to name the slices that can start |
| `pilot reviewers [<file>... \| --since <ref>]` | the implementer, QA, and whoever cuts a plan or a small job | to choose the one language reviewer of a change and the rules folders it reads; with no argument, every folder and its reviewer |
| `pilot small --ticket <itm_id>` | a small job's builder | to measure its branch: whether it is still small, or has to ask you |
| `pilot state --ticket <itm_id>` | any agent, or you | to read a job: each part and its age, what waits and why, each agent's stop or last sign of life, the last red check, the note. The tools record all but the note |
| `pilot integrate` | the co-pilot (and QA, or the pilot) | to merge each slice into `feat/<slug>` |
| `pilot integrate --trial` | QA | before its gate2, to try the feature's tip on your pilot branch; merges nothing into it |
| `pilot pr --ticket <itm_id>` | the deck | after a gate1, each `deck_status` of its ticket, and QA's walkthrough or gate2 comment, to open or update the feature PR and QA's one comment on it |
| `pilot land` | the deck | after your Gate 2 Sign off, to merge main into your pilot branch first when it lacks main (a conflict there pushes nothing and is kept in `<checkout>-sync`; landing again resumes it), then the feature, and keep one open release PR from your pilot branch to main: `main gets pilot: #<n>`; a run cut from main before ADR 0231 has its open PR moved onto your pilot branch first (`retarget #<n> to <pilot>`), so the landing push merges it |
| `pilot sync` | the pilot | at a ticket's take (or by hand), and first inside every landing, to take the default branch into your pilot branch |
| `pilot handoff` | the pilot | when its context is full |
| `pilot landing <gate2-id>` | whoever wants to watch it, in the background | after your Gate 2 Sign off; waits for the deck's landing and prints how it went |

A ticket that must wait for others says so with `deck_ticket after`: `after` is the whole list of ticket ids it starts after, and `[]` clears it. The architect sets it before Gate 1, and the pilot at any time. The build lane skips the ticket until each one lands or closes. On the Tickets page it names them, and while one of them waits on you it carries that one's "waiting on you" link. When every ticket ready to build waits on you for 20 minutes, the deck posts one message naming the quickest step.

One line (ADR 0231): every run is cut from your pilot branch and lands on it, and main gets the features only through the one release PR, which you merge whenever you like.

For looking under a run: `pilot budget` sets how many agents each lane holds, `pilot analytics <slug>`
prints a run's tokens, tool calls and time per agent, `pilot ps` and `pilot gc` list and stop
orphaned processes, and `pilot worktrees prune` removes merged-clean worktrees. `pilot help` lists the rest.

## Who writes GitHub

The deck does, by `pilot pr`, and the crew never does (ADR 0182). On a gate1 post, every `deck_status`, and a walkthrough or gate2 post with a comment, for a ticket with a gate1, the deck opens or rewrites the draft feature PR `feat/<slug>` (its body and its base) and posts QA's one comment on it. A failed write puts one line, `feature PR not updated: <line>`, on the ticket's thread and is retried on the next trigger. Agents push their own branches, and the implementer opens its own draft slice PR; nothing else they run writes to GitHub.

## What the classifier is told

A Start writes an `autoMode.environment` block into `~/.claude/pilot/start-settings.json`, the settings file the session is started with, so the auto-mode classifier knows about the pilot's own environment. The block is `"$defaults"` (the classifier's built-in environment) followed by the pilot's lines: one on the trusted repository (the git repository the session started in and its worktrees, and none when the session did not start in a git repository), one saying that in a confirmed pilot worktree a build-output directory at the root (`node_modules`, `dist`, `build`, `target`, `coverage`) is regenerable, so deleting one loses no work, but only when the delete command itself runs only if `git check-ignore -q` on that directory succeeds (the classifier reads commands, not their output). The lines are the `CLASSIFIER_ENVIRONMENT` constant in `deck/run-env.mjs`; read them there.

The block loosens no rule. It adds no `allow` rule and grants no permission: it only gives the classifier context for its own judgement. Your own `autoMode` block in `~/.claude/settings.json` is not touched; `claude auto-mode reset` resets that block, and does nothing to the pilot's.

To see what the classifier is told, run `claude --settings ~/.claude/pilot/start-settings.json auto-mode config`; the merged environment lists your own lines first (if you have an `autoMode` block), then `"$defaults"`, then the pilot's lines.

To turn the block off, start with `PILOT_CLASSIFIER_ENV`=off set in the environment. `CLASSIFIER_SWITCH` in `deck/run-env.mjs` names the variable, and it matches the value `off` exactly, case-sensitive: `OFF`, `0` or any other value keeps the block. With it off, the Start writes no `autoMode` entry. The deck's Start reads the deck process's environment, so to turn the block off for deck Starts, set the variable and restart the deck (for `pilot start`, it is the shell's environment).

## Which tests run when

The full suite (`npm test`, every test file) runs once per feature, at `pilot land`, unless that code already passed it. Every step before it tests only the selection: the test files the diff touches, the tests that import a changed module (directly or through others), the tests that name a changed file, and the whole-tree tests. `npm run pilot:test-since -- --since=<ref>` runs that selection and prints `selected <n> of <m> test files since <sha7>`; where the diff touches `package.json`, the lockfile, the gate, the selector, or a script no test reaches, it runs the full suite and prints `full suite: <reason>`. Only a full run takes a gate slot.

Every ticket with a signed plan takes the full run, whatever its slice count.

A **small job** has no plan and holds no lane: up to 300 changed lines outside tests, two at once in a repository, one builder and one separate reviewer. It starts beside whatever is building and lands only on your Sign off. If it outgrows 300 lines, it asks you. Work on sign-in, permissions, secrets or data that cannot be recovered is never small. The Tickets page lists small jobs under their own heading, and the Status page shows what each is doing.

For a ticket with a signed plan, QA posts a walkthrough unless the signed plan has `surface: false`; on `surface: false` its checks table rides in the gate2, and the gate2 is your one press. A walkthrough or report step that is a command shows its shell and directory above it: commands run in PowerShell on Windows, your login shell elsewhere, unless a step names another.

| Step | Runs |
| --- | --- |
| a slice's phase gate | the selection at slice scope (`PILOT_TEST_SCOPE=slice`): a trigger file, a script no test reaches or an overlong selection runs the matched files and the whole-tree tests, cargo does not run (its row says `cargo: skipped`; integrate takes that row and runs no cargo, which runs at CI and at land), and the scope line ends `; deferred: <reason>, ...` |
| the fix round, QA, the lander's resolution | the selection (`npm run pilot:test-since`), wide |
| `pilot integrate` (the slice, the base, a resumed merge) | the selection since the start of the merge, at merge scope (`PILOT_TEST_SCOPE=merge`): imports are not followed past an unchanged file that more than 100 tests reach, nor is that file's name matched, unless a changed script has no test short of one; a changed `.md` file adds the tests that quote its top folder. A trigger file, a script no test reaches or an overlong selection runs the full suite. The scope line ends `; deferred: tests past a hub`, and only another integrate reuses that run |
| `pilot sync` | the selection, wide |
| `pilot land`'s merge of the feature into your pilot branch | the full suite, once; since the tree green CI proved, the selection |

Tests run only when what they check has changed. Each step above, and the gate1 check, first asks for the newest run of the same code on this computer, and says in one line what it did:

- `tests reused: qa 533df25 (same code)`: a green run already covers what the step needs, so none starts. A run that tested everything covers any step; a slice's or a merge's selection never covers a landing. Green CI covers QA and a landing.
- `tests reused: qa 533df25 (only the run record changed)`: the one file that differs is the run's own `docs/design/<slug>/run.json`. Any other change, another feature's record included, runs the tests.
- `tests run: <why>`: no green run of this code, or the last one was red.

A repository selects only through a `package.json` script named `pilot:test-since`, which pilot starts with `--since=<sha>`. One without it, or one tested by `git config pilot.test`, runs its own full test command at every step. The Linux referee and CI run `node scripts/gate.mjs`, full, unchanged (ADR 0166).

## Small breaks fix themselves

A self-right is one agent the deck starts for a small break: CI red on your pilot branch or on a feature branch no crew holds, or a small cause the problem analyst confirmed. It asks you nothing and needs no Sign off (Gate 2 in `rules/vertical-execution.md`). While it runs, Tickets shows one line for it, with nothing to press.

- **What lands.** One merge commit, on your pilot branch, once the change is inside the bar, a second agent has read it, CI is green on that exact commit and the tests pass on the merge. A fix to a feature branch is pushed there before its checks run, and that branch still waits for your Gate 2. It never lands on main. Closing reports gets one line: what broke, what changed, the commit. To undo a fix on your pilot branch, `git revert -m 1 <sha>`; on a feature branch, `git revert` its commits.
- **What does not.** A fix past the bar or refused by the second agent goes nowhere, and one still red in CI after 3 tries never reaches your pilot branch. Each becomes a `Case:` report for the opportunity analyst, who brings you one proposal.
- **Pausing it.** Press Pause deck on the deck's page, or run `pilot deck --pause on`; `pilot deck --pause off` resumes. This pauses the whole deck, in every repository: self-right has no switch of its own. While the deck is paused no self-right agent starts; one already running finishes.
- **Changing the bar.** The limits are `BAR` in `scripts/self-right-bar.mjs`. Change them there and in the one sentence that states them in both `agents/pilot-problem-analyst.md` and `agents/pilot-opportunity-analyst.md`. The same script holds the protected paths, which no self-right may touch.
- **On a scratch deck** it is off unless `PILOT_SELF_RIGHT=1` is set in that deck's environment.

## Your pilot branch

Gate 2 lands on your pilot branch, `<login>-pilot`, never on a branch shared with another user, so two people on
one remote each land on their own line.

- **Derivation.** The first `pilot base`, `pilot sync`, `pilot land` or `pilot doctor` in a
  repository reads your login from the host CLI (`gh api user`, or `glab api user` under `gitlab`), lower-cases it
  and appends `-pilot`: `HazzardRust` becomes `hazzardrust-pilot`. A login git would not take as a branch name as it
  stands is refused, never cleaned into one.
- **`pilot.branch`.** The name is stored once, in the repository's local git config, and every later command reads
  it there with no login read: `git config pilot.branch` prints it. The environment variable `PILOT_BRANCH`
  overrides it for one process. Either is accepted only as `<name>-pilot` in lower-case letters, digits, `.`, `_`
  and `-`, starting with a letter or digit, or as the legacy `pilot`. With no host (`pilot host none`), or signed out with nothing stored, a command stops with one line naming
  `gh auth login` (or `glab auth login`) and `git config pilot.branch <name>`; set it by hand once with
  `git config pilot.branch <name>-pilot`. `pilot doctor` shows the name and where it came from, and warns, never
  switches, when the signed-in account's `<login>-pilot` is not the stored name.
- **The move.** In a repository that has the legacy branch `pilot` and no `*-pilot` branch on `origin`, the first
  `pilot base` creates your pilot branch at `pilot`'s tip. Each feature PR whose base is `pilot` is
  retargeted to it on its run's next status write. Run records with that base, and landings made before the move, read as yours. A second
  user joining after the move starts from the default branch's tip, never from the stale `pilot`.
- **Deleting `pilot`.** Nothing writes, moves or deletes `pilot`: it is left for you to delete, on the host and in
  each clone, once your open PRs show their new base. Until then it is read only.

## Where run branches live

A run's branches (your pilot branch, `design/`, `slice/`, `fix/` and `qa/`) go to `origin` by default, and all but the pilot branch are deleted from the remote they live on once they are merged, never before. `feat/<slug>`, the head of the feature PR, is always on `origin`, and is deleted there by `pilot branches prune` once its PR merges. The git setting `pilot.remote` moves the rest: `git config pilot.remote none` keeps run branches local, and `git config pilot.remote <name>` sends them to that remote instead (it must be a name `git remote` lists). `pilot branches prune --slug <slug>` deletes that run's merged ones that are still around; add `--dry-run` to see them first (ADR 0134).

## Plugins in a repository

A plugin is on in a repository because a settings scope says so. Claude Code reads three of them, and a higher scope's value wins per plugin:

| Scope | File | Who writes it |
| --- | --- | --- |
| user | `~/.claude/settings.json` | you only, with `claude plugin enable\|disable <id> --scope user` |
| project | `.claude/settings.json`, committed | the architect, in the ticket's design tree; it lands with the feature PR |
| local | `.claude/settings.local.json`, git-ignored | the pilot, in the checkout |

`pilot plugins` prints the report: every plugin that loads here, its scopes, its source, its skill and MCP server counts, and its evidence: calls in this repository's transcripts in the last 30 days (`used`), how many projects called it (`everywhere`), and why planned work needs it. It writes nothing.

`pilot plugins --proposal` turns the report into lines, each with its scope, its cost, the settings file it writes and the `claude plugin` command that writes it. A plugin used in 2 or more projects stays at user scope, with a project drop where this repository does not use it. Every other plugin enabled at user scope is a user drop, and gets a project add if this repository uses or plans it. The pilot never writes user scope. User lines are printed for you to run at a terminal.

When a ticket enters planning and `pilot plugins --declared` exits 1 (the committed `.claude/settings.json` has no `enabledPlugins` key), the pilot posts the proposal once, Yes / Change. An empty `"enabledPlugins": {}` counts as a list, so a repository is asked only once. A local-only list does not count. In a linked worktree, `claude plugin ... --scope project` writes that worktree's own `.claude/settings.json` (probed with Claude Code 2.1.346), which is why the architect runs those lines in the design tree.

## Two devices, one repo

You can carry on work on one repository from a second device that has pilot and the same accounts signed in. Git is
what the two devices share, and nothing else (ADR 0207):

1. Git is the shared state: work moves between the devices only as pushed branches, your pilot branch and the PRs on the remote. Both devices sign in to
   the same account, so both derive the same `<login>-pilot` with nothing shared but git.
2. Each device runs its own deck. Its tickets, threads and run records stay on that device; nothing syncs them, and
   you move them only by hand (below).
3. One device, the owner, holds the queue and lands on your pilot branch. Which one is your convention; no setting enforces it.
4. The other device hands its work over as a pushed branch and a PR, never as deck data.

Two decks landing is already safe in git: `pilot land` fetches, re-merges once onto a pilot branch that moved, pushes
without force, and on a second move stops and asks you to run it again. So the owner rule is about the queue: two decks
must not cut the same slug. `pilot doctor slug <slug>` says whether a slug is taken on either remote, never free when
it cannot tell (`pilot help` has its output); the pilot runs it before it names a slug, and bare `pilot doctor` and
`pilot start` check the slugs this deck has queued.

### Setting up a second device

On device 2, in PowerShell on Windows or your login shell elsewhere:

1. Install pilot as the README's install prompt says (`claude plugin marketplace add HazzardRust/pilot`, then
   `claude plugin install pilot@pilot` and its `docs/INSTALL.md`), or `claude plugin update pilot@pilot` where it is
   already installed; `pilot help` then lists `pilot host` among its commands.
2. Clone the repository, from the URL `git remote get-url origin` prints on device 1: `git clone <url>`, then `cd` into it.
3. Set the same host as device 1, whose `pilot host` prints it: `pilot host <github|gitlab|none>`.
4. Set the same run remote as device 1, whose `git config pilot.remote` prints it (nothing printed is `origin`):
   `git config pilot.remote <name>`, after `git remote add <name> <url>` when it is not `origin`, since a fresh clone
   has only `origin`. Never `none` on either device: local run branches are invisible to the other, so
   `pilot doctor slug` cannot see the other device's `design/` branches.
5. Sign in the CLIs on PATH: `gh auth status` (or `glab auth status` under `gitlab`) names your account, and `claude`
   starts signed in to the same account as device 1.
6. Check the device: `pilot doctor` in the clone shows no `fail` row. A `fail` row prints its fix below it; run that,
   then `pilot doctor` again.
7. Start: `pilot start`. Leave the queue and the landings to the owner, and hand this device's work over as rule 4 says.

### Moving the store to another device

To carry the deck's tickets, threads, chats, run records and private plans to a new machine, export on the old one and import on the
new one. Nothing syncs them (ADR 0230): a bundle moves only when you move it.

1. On the old device: `pilot store export [<file>] [--logs]`. It writes one bundle of the portable store, never the
   secret, the pids or a backup, and prints each open run's worktree that holds work not on its remote (uncommitted
   changes or unpushed commits). Push those first; export writes the bundle either way. `--logs` adds the deck's logs.
   Plans travel with every saved version, and export saves the unsaved ones first.
   An open ticket whose signed plan the run store no longer holds is named, and the bundle does not hold that plan.
   Export then refuses to replace an existing file, so your last good bundle stays: name another file.
2. The old device's queue is now handed over: its next deck start warns that it may be owned elsewhere, and
   `pilot doctor` shows an `exported` row with the time.
3. Copy the bundle to the new device. Install pilot and clone the repository there as `### Setting up a second
   device` says.
4. On the new device, with no deck running: `pilot store import <bundle> --dry-run` prints what the import would
   write and writes nothing. Then `pilot store import <bundle>`. `home` maps to this home and a drive root to the
   same drive; any other root needs `--root <name>=<path>`. Over a store that already holds data, add `--replace`:
   the old files are set aside under `replaced-<date>/`, never overwritten. A repository's plans already on this device
   are set aside the same way when the bundle carries that repository's, and left alone when it does not.
   A repository finds its plans by its origin address. One with no origin, or whose address has changed, does not:
   import prints a `git config --local pilot.plans <key>` line for each repository's plans; run it in that clone.
5. Rebuild the worktrees: import prints one `git -C <repo> worktree add <worktree> <branch>` line for each open run
   whose worktree is missing here, and creates none. Run the ones you want.
6. Start the deck. Runs have no session, leases are released, and a landing that was running reads `interrupted on
   <host>`; start it again.

## Moving to a fresh public repository

The move replaces the private HazzardRust/pilot, and its history, with a public repository of one
commit whose tree is `main`'s tip. It is yours to run, once, after the release PR has merged into
`main`: no agent runs a step under "On GitHub" (ADR 0172). `<scratch>` is an empty folder outside any
repository, `<archive>` the old repository's new name (for example `pilot-archive`), and `<noreply>`
your GitHub noreply address, `<id>+HazzardRust@users.noreply.github.com` (Settings > Emails).

### Before the move

In the old checkout, with `git fetch origin` run first:

1. Nothing is in flight: `gh pr list --state open -R HazzardRust/pilot` prints nothing.
2. The published tree scans clean: `git archive -o <scratch>/tree.tar origin/main`, then from `<scratch>`
   `mkdir tree` and `tar -xf tree.tar -C tree` (a pipe corrupts the archive in Windows PowerShell 5.1), then `gitleaks dir <scratch>/tree --redact -r <scratch>/gitleaks.json` exits 0 and
   the report is `[]`. Without gitleaks installed, `docker run --rm -v <scratch>:/s zricethezav/gitleaks:latest dir /s/tree --redact -r /s/gitleaks.json`
   runs the same scan.
3. The builder makes the one commit: `node scripts/fresh-repo.mjs --from origin/main --pilot origin/<login>-pilot --email <noreply> --out <scratch>/new.git`
   prints the commit's sha and the push command, and pushes nothing. It refuses, building nothing,
   when your pilot branch holds changes `main` lacks or the address is not a noreply one.
4. Check what it built: `git -C <scratch>/new.git rev-list --count main` prints `1`, and
   `git -C <scratch>/new.git log --format='%ae %ce' main` prints only `<noreply>`.

### On GitHub

Irreversible, and in this order: the rename frees the name, and creating the new repository under it
ends GitHub's redirects from the old one.

1. `gh repo rename <archive> -R HazzardRust/pilot` makes the old repository the archive.
2. `gh repo create HazzardRust/pilot --public --description "Pilot Deck Claude Code"` creates the
   new one, empty.
3. `git -C <scratch>/new.git push https://github.com/HazzardRust/pilot.git main` pushes the one
   commit; the Gate workflow runs on it.
4. `gh secret set CLAUDE_CODE_OAUTH_TOKEN -R HazzardRust/pilot` asks for the token and reads it from
   the prompt; never type the value into the command. `gh secret list -R HazzardRust/pilot` then names it.
5. The `main` ruleset: Settings > Rules > Rulesets > New branch ruleset, targeting the default branch,
   with "Restrict deletions", "Block force pushes", "Require a pull request before merging" and
   "Require status checks to pass" naming the Gate check from step 3's run.
   `gh api repos/HazzardRust/pilot/rulesets` then lists one.
6. `gh repo archive HazzardRust/<archive> --yes` archives the old repository; it stays private.
7. On your account, Settings > Emails: tick "Keep my email addresses private" and "Block command line
   pushes that expose my email", so a later commit made with the personal address is refused.

### After the move

1. A fresh clone: `git clone https://github.com/HazzardRust/pilot.git`, then in it
   `git config user.email <noreply>` and `pilot base`, which prints
   `base pilot <sha> (created from main)`.
2. The old checkout, whose `origin` now reaches the new, unrelated history:
   `git -C <old checkout> remote set-url origin https://github.com/HazzardRust/<archive>.git`.
3. The plugin's marketplace clone: `claude plugin marketplace update pilot`. If it fails, remove and
   re-add it: `claude plugin marketplace remove pilot`, then `claude plugin marketplace add HazzardRust/pilot`,
   and `claude plugin install pilot@pilot` if the plugin went with it.

### Links from before the move

PR numbers and mergeShas written before the move, in run records (`docs/design/*/run.json`) and
briefs, point at the archive, `HazzardRust/<archive>`, which stays private and archived. The same
number on the new repository is a different PR, and a pre-move sha is in none of its history. Nothing
rewrites them.

## Releasing the Rune deck

A plugin install fetches the Rune deck CI built for its version, checked against the pin it ships in
`deck/rune/release.json`. To release: run `npm run release`, which commits the next
patch version on your pilot branch (`<owner>-pilot`) and pushes it; `npm run release -- minor`, `major` or
`<x.y.z>` picks another. The push runs Rune release, which builds the three binaries, publishes release
`v<x.y.z>` holding them, and commits the pin to the pilot branch before it publishes; main gets the pin
with the release PR. A version already published builds nothing, a push to any other branch releases
nothing, and a `plugin.json` and `package.json` that disagree fail the run. If the pilot branch moved
under the pin's push, the run pins the new tip once more while it still names the version.

The fallback is a dispatch: `gh workflow run rune-release.yml --ref <branch>` (Actions, Rune release, Run
workflow) releases from any branch, for a run that failed or a version that never landed on the pilot
branch. A failed run deletes its draft, and the next run deletes any draft left behind, so dispatching
again is always safe.

`PILOT_RUNE_NO_FETCH=1` is for tests only: `pilot deck` still opens a release build or an already fetched,
verified binary, but never downloads one, so a test's child `pilot deck` reaches no network. Do not set it
for real use, where it would keep a pinned release from ever being fetched.

## Slow gates on Windows

Windows Defender's real-time protection scans every file before it opens, and a gate opens
thousands, so on Windows the scanner can take more CPU than the tests. `pilot doctor` says
whether real-time scanning is on, and whether your projects root (the folder your repositories
sit in) is on a Dev Drive in performance mode or excluded; without an administrator it says it
cannot tell. `pilot doctor defender` prints that row alone. It reads and advises only, and never
changes Defender. Its first step, done once by you as administrator, is the folder exclusion:
one cmdlet, the largest cut, undone with `Remove-MpPreference`, though files under the root are
then never scanned, postinstall scripts included. The Dev Drive in performance mode is the
upgrade: it keeps the scan but moves it after the open, at the cost of a new volume and moving
your worktrees onto it:

```text
one-time, as administrator: Add-MpPreference -ExclusionPath '<projects root>' (reversible with Remove-MpPreference)
upgrade, as administrator: create a Dev Drive in performance mode and move <projects root> onto it (Settings > System > Storage > Advanced > Disks & volumes > Create Dev Drive)
```

## When the deck misbehaves

The deck is one background process on port 4321. These are the places to look, in the order a
problem usually needs them.

### Where the deck writes

The deck keeps its store in `~/.claude/pilot`, or in the directory `PILOT_DECK_DIR` names, and its
log is `deck.log` there. Everything the deck prints to stderr is also written to it: the
`[deck] serving` line with its pid at start, each request it refuses, and a `[deck] crashed:` line
with the stack if it dies. At 1 MB the file is emptied the next time a deck starts, so it holds
the current deck's story and not much before it.

### Is it running

`pilot status` asks the deck's url who answers. It prints the deck's pid, its version against the
plugin's (marked stale when older), how long it has been up and the live agents by repository, and
then the last 20 lines of `deck.log` whether or not a deck answered. It exits 0 with a deck and 1
without one, so a script can use it.

### A stuck deck

`pilot ps` lists the processes the pilot started on this machine (deck daemons, waits, test
runs), one per line, each marked `live` or `orphan` with the reason. `pilot gc` stops the orphans
`pilot ps` names, and only those. It never stops a live deck. Read the reasons `pilot ps` gives first:
a `wait` marked `no claude ancestor` can belong to a live session whose process chain is broken, and
`pilot gc` stops it. If the deck itself will not answer, the pid in the `[deck] serving` line of
`deck.log` is the deck's, and ending that process lets the next session start a fresh one.

### Port 4321 is held

`pilot doctor` has a `port <n>` row (4321 by default). `pass` with `free` means nothing holds it (a refused connection reads as free), and `pass` with
`our deck, pid N` means the deck is up. `fail` with `held by another program` means something that
answers on the port is not a deck, because it did not return a deck's health reply, and the reason
beside it (no answer within 1000 ms, an HTTP status with no deck health, or a network error code) says what it did instead. The deck
does not take a port from a program that holds it. Stop that program, or run the deck elsewhere
with `PILOT_DECK_PORT`, which every `pilot` command then follows. Its `deck version` row says when
the running deck is older than the plugin.

## The deck's secret

The deck wants a secret on every request except `GET /open`, the page's own styles and scripts, and
`GET /api/health` (ADR 0164). An API request without it gets a 401 that names the file to read it
from, never its value.

### Where it lives

The secret is `deck.secret` in the store dir, beside `deck.pid` (`~/.claude/pilot`, or the directory
`PILOT_DECK_DIR` names): 32 random bytes as hex, made the first time a deck starts, 0600 on Linux and
macOS, and reused on every start after. A scratch deck has its own in its own dir. Every client this
package ships reads the file on each request and sends it as `Authorization: Bearer`; the agents and
hooks need nothing set.

The browser gets in through the open file, `deck-open.html` beside it, also 0600, which is the only
other file in the store dir that holds the secret; a signed-in browser also keeps it in its cookie,
and may keep the `/open?key=` address in its history. `pilot deck` prints the open file's path, never the secret, and opening
that file signs the browser in: it goes to `GET /open?key=`, which sets a cookie named for the port
(`pilot_deck_4321`) and answers 200 with a forward to `/` from the deck's own address. A tab without
the cookie, such as a bookmark from before the secret, shows a page saying to open the deck with
`pilot deck`.

### What it stops, and what it does not

It stops other users on this machine, and programs that can reach 127.0.0.1 but cannot read your
files: sandboxed Mac apps, and containers that reach the host's loopback, as Docker Desktop's
`host.docker.internal` does. It does not stop any process running as you. Such a process can read
`deck.secret`, the agents' own shell included, and nothing on loopback can tell your processes apart
(ADR 0164, L8).

Two limits follow from where it lives. Clients send the secret to whatever answers on the deck's
port, so another user who binds that port before the deck starts could collect it. And 0600 does
not apply on Windows: there the file is protected only by your user profile's permissions.

### Rotating it

`pilot deck --rotate` deletes `deck.secret`, makes a new one, rewrites the open file and opens the
deck through it, unless `PILOT_DECK_NO_OPEN` is set or the deck is a scratch copy. A running deck
refuses the old secret from its next request, and no client needs a restart; any other browser is
refused until it opens the open file again. Deleting `deck.secret` by hand also replaces it, but leaves the open file holding the old one
until the deck next starts.

The secret is never printed or posted: `pilot deck`, `--scratch` and `--rotate` print the open file's
path and never the secret, and it is in no `deck.log` line, no `/api/health` or 401 body and no item.
Never paste it into a thread or a commit.
