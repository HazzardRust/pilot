# Pilot

The pilot is an orchestration package for Claude Code: one main session interviews the user and holds the gates while a small crew of agents designs, implements and reviews a feature of any kind of software slice by slice and QAs it whole. This context covers the package and its deck.

## Language

### The run

**Pilot**:
The main Claude Code session the user talks to. It grills, holds the queue and the gates, and spawns the crew.
_Avoid_: Orchestrator, main agent, controller

**Crew**:
The agents the pilot spawns: explorer, architect, implementer, fundamentalist, QA, teacher, auditor, problem analyst, opportunity analyst.
_Avoid_: Subagents, workers, team

**Decisions pass**:
The fundamentalist's first pass, over every L, A and S of the artefact against the built diff; its output is report item 1's opening table, one row per id, each with a verdict of needed, drop or simplify.
_Avoid_: Design review, architecture pass

**Decision finding**:
A row of the decisions table whose verdict is drop or simplify; it is a finding like any other.
_Avoid_: Design finding, big-picture finding

**Evidence run**:
One `pilot evidence` call over a feature's diff, giving one diff coverage and one diff mutation result.
_Avoid_: Evidence runner (the agent that runs the other checks)

**Covered changed line**:
An added logic line of a JavaScript file that some selected test file's process ran; only such a line is mutated.

**Baseline-red file**:
A selected test file that fails on the unmutated tree, so it kills no mutant.

**Principles record**:
The run record's `principles` field: the pass ran, with `at` and the report, or did not, with why.

**Finding line**:
One entry of the run record's `findings`: `{source, decision, what, fixed | notFixed}`.

**Run**:
One piloted feature, identified by repository path plus slug. Several runs can be live at once.
_Avoid_: Session, job, project

**Spec**:
The numbered behaviours a feature must deliver, each with the evidence that shows it done, agreed with the user before any design question and carried in the artefact.
_Avoid_: Requirements, PRD, acceptance criteria, user stories

**Layer**:
A whole piece of work a person can use, built by one agent on one branch; a plan is one layer unless a split reason applies.
_Avoid_: Tier, horizontal layer, phase

**Slice**:
A small part of a plan that serves its layers: what they share, a risky part proven first, their join, or a fix added later. A layer or a slice is one `S<n>` row, one pushed branch and one `feat(<slug>): S<n> <title>` commit with `Reviewed-by:` lines on the integration branch, and opens no PR; in a name such as slice file or slice scope the word covers both, as in plans signed before layers.
_Avoid_: Ticket, step

**Split reason**:
Why a part of a plan is separate: `too big` or `independent` makes a layer; `risky first`, `shared part` or `join` makes a slice.
_Avoid_: Cut reason

**Integration branch**:
`feat/<slug>`, the branch every slice is integrated into and the head of the one feature PR, which lands on the pilot branch at the Gate 2 Sign off press.
_Avoid_: Feature branch, trunk, release branch

**Pilot branch**:
`<login>-pilot`, the signed-in user's own branch in a repository and the one their Gate 2 lands on; derived once from the host CLI's login, lower-cased (set by hand with no host), and stored as the `pilot.branch` git setting. Each user of a repository has their own.
_Avoid_: Trunk, develop, staging

**Legacy pilot**:
`pilot`, the one shared branch from before each user had a pilot branch; read, never written. The first `pilot base` copies its tip to your pilot branch, and you delete it when content.
_Avoid_: Pilot branch, old pilot

**Base**:
The ref a run is cut from and keeps taking, as `pilot base` prints it: the default branch or the lower `feat/<N>` on a host, the pilot branch with no host or another run remote.
_Avoid_: Parent branch, upstream, target

**Take the base**:
Merge the base's current tip into the integration branch with a merge commit, inside `pilot integrate`.
_Avoid_: Sync, rebase, update the branch

**Land**:
Fast-forward the pilot branch to a feature's tip after taking the pilot tip into it, at Gate 2, with `pilot land`; the only way work reaches the pilot branch.
_Avoid_: Merge, ship, release

**Resolved merge**:
A feature's tip merged with the pilot branch, its conflicts edited by the lander; the landing puts it on the feature branch, and lands it once its checks are green.

**Sync**:
Merge the default branch into the pilot branch with `pilot sync`; the only way the default branch's work reaches the pilot branch.
_Avoid_: Take the base, rebase, pull

**Promote**:
Merge the one main PR, the pilot branch → the default branch, with a merge commit; the user's act, never the pilot's.
_Avoid_: Release, ship, land

**Open run**:
A run of this directory whose feature PR is open, draft or ready.
_Avoid_: Active run, live run

**Turn**:
The one place a big test run holds on a machine while it runs: a full suite, a landing's tests, or a selection of over 200 test files.
_Avoid_: Slot, lock, queue place

**Fix round**:
The pilot's verdict on a principles review, and QA, already the branch's writer, landing the kept findings on it.
_Avoid_: Rework, follow-up, patch

**Step skill**:
A skill the pilot Reads at its own step, never preloaded, marked `disable-model-invocation: true` so it costs the start nothing until that step is reached.
_Avoid_: Preloaded skill, plugin skill

**Idea case**:
A chat message proposing something whose deliverable is not named, sent to the opportunity analyst as `idea: <thread id>`.
_Avoid_: Feature request, problem

**Problem**:
A deviation from expected behaviour whose cause is unknown and that the user wants solved, such as a bug, a slowness or a recurring failure; the problem analyst's, never a fact lookup, a new feature or a fix whose cause is known.
_Avoid_: Issue, incident, bug report

**Confirmed cause**:
The one difference whose change, in the analyst's experiment, makes the failing loop pass or moves the timing past its bar, and whose revert brings the deviation back; only a confirmed cause starts a self-right or becomes a case, and an opportunity is rooted in one.
_Avoid_: Root cause, likely cause, suspect

**Case**:
What the opportunity analyst is handed: a finished problem analysis whose fix is past the self-right's bar, or the report of a self-right that ended without landing.
_Avoid_: Ticket, incident, handoff

**Opportunity**:
A proposal row the opportunity analyst found in a case, of one kind: fix, further, latent or extension.
_Avoid_: Idea, improvement, suggestion

**Redesign**:
A candidate fix that changes what holds or does the work: the data's shape, who owns it, or the path it takes, written "handles X like this instead of that".
_Avoid_: Restructure, re-engineering

**Trim**:
A candidate fix that keeps the design and does less of it, such as fewer calls or archiving sooner; never a redesign.
_Avoid_: Optimisation, reduction

**Repair**:
A candidate fix that keeps the design and corrects a fault in it.
_Avoid_: Patch

**Rung**:
One step of "a bit further" past a case's chosen fix, with its own added cost in slices and the gain it buys.
_Avoid_: Phase, stretch goal

**Latent gain**:
Another instance of a case's confirmed weakness elsewhere in the system, found by search rather than by accident and sized by a measurement or a count of sites.
_Avoid_: Hidden bug, tech debt

**Procedure**:
The QA agent's walkthrough item for the whole feature, the user's ticket before Gate 2: a look for taste at what QA left running, UI first, with its machine checks in a table under the steps.
_Avoid_: Test plan, checklist, script

**Artefact**:
The architecture document for a run: spec, design, locked and assumed decisions, slice DAG, verdicts, status table.
_Avoid_: Plan, PRD

**Run store**:
Pilot's private folder of run files, `plans/` under the pilot folder: one local git repository per user repository, never pushed.
_Avoid_: Plan store, private repository

**Run folder**:
One run's files in the run store: its artefact, slice files, brief, notes, principles report and run record.
_Avoid_: Design folder, plan directory

**Plan version**:
The run store commit a plan was saved as; a gate1 and a signed plan name it `planVersion`, never `sha`.
_Avoid_: Plan sha, revision

**Code sha**:
A commit in the user's own repository; the field is `sha`.
_Avoid_: Plan version, artefact sha

**Old-style run**:
A run whose artefact is committed in the user's repository; its files stay there until it ends.
_Avoid_: Legacy run, committed run

**Personal text**:
A user folder, a temp folder or a real email address, in a file, a commit message or PR text.
_Avoid_: PII, secret, sensitive data

**Push check**:
Git's run of the personal text scan just before a push, in a pilot session.
_Avoid_: Pre-push hook, push guard

**Slice file**:
One slice's fields in a file of their own in the run's design folder, beside the artefact, which keeps the slice list; a brief passes its path.
_Avoid_: Slice section, ticket

**Interface block**:
The fenced block in a slice file holding the seams that slice creates or changes, as they stand after it: declarations, types and one-line comments only.
_Avoid_: Contract, pseudo-code

**Owning slice**:
The one slice whose Interface block states a seam; any other slice names it as `S<n>'s <symbol>`.
_Avoid_: Defining slice, source slice

**Seam change**:
An implementer's request to alter an Interface block, sent to `main` as the replacement block; the pilot decides it and edits the block in place, in the owning slice file.
_Avoid_: Interface drift, signature tweak

**Drop**:
Leaving out an interface name, a behaviour or a function the signed plan gives a slice. Only the user's own answer allows it, named on the slice file's `Cut:` line; a part renamed or moved to a later slice is not dropped.
_Avoid_: Descope, trim

**API surface**:
Every entry point one kind of caller crosses into a module or system, with what it promises; the whole a changed part is read against (`skills/api-design`). It is `codebase-design`'s Interface seen from one kind of caller.
_Avoid_: API (alone, for one function)

**Behaviour**:
One numbered line of a slice file's `## Behaviours`, a thing a user can watch happen, with the evidence it takes.
_Avoid_: Test plan, test step

**Edge case**:
A way a spec line meets an input or state at its edge: one `E<n>` row of the artefact's `### 2.1 Edge cases`, saying what the person sees. Its category is one of the eight kinds of edge every spec line is searched through (`skills/edge-cases`).
_Avoid_: Corner case, failure mode

**Evidence kind**:
`test`, `run`, `look` or `read`; the slice names it per behaviour, the implementer picks the instance, and `test` is for deterministic logic.
_Avoid_: Proof type, verification mode

**Reference picture**:
The PNG of how a screen should look, attached to Gate 1 under its `Reference:` line and signed with the plan; the implementer opens it before the first edit.
_Avoid_: Target image, design comp

**PR picture**:
An image an agent chose for the pull request, published with its caption once uploaded. Not a reference picture, which shows how a screen should look and is never published.
_Avoid_: Screenshot, attachment

**Pair**:
One PNG of a screen's reference picture beside the built screen, joined by `pilot look pair`; the reviewer, QA and the user judge the look from it.
_Avoid_: Before and after, comparison shot

**Ledger row**:
One line of the user's test ledger, written once a test process has exited, with its own exit and the exact tree and command it ran, stamped by the ledger with its writer's platform and node; a later run on the same code, which only the run's own record may differ from, takes the newest row as its proof when it passed and covers what is asked, and starts no tests.
_Avoid_: Test cache, test result, run record

**Slice scope**:
The narrower test run of an implementer's phase gate: what the selection would widen to the whole suite is deferred to integrate and named in the scope line, and the cargo step to CI and land, so a slice-scope row proves the slice and never the merge.
_Avoid_: Partial run, quick test, fast gate

**Gate 1**:
The user approving the artefact, on the pilot's `gate1` thread.
_Avoid_: Plan approval, sign-off

**Gate 2**:
The user pressing Sign off on the whole feature, running where it is meant to run, after the procedure, on the pilot's `gate2` thread citing the signed walkthrough when there is one.
_Avoid_: Acceptance, QA pass

**Plain answer**:
The opening of a gate2: its five labelled parts, Straight answer, Better, Worse or costlier, How sure and My read, in that order, up to the first table, Security line, Verdict or Gate line, or second-level heading; the checks stay below it.
_Avoid_: Summary, TL;DR, executive summary

**Jargon token**:
A sha, a file path, an item, slice, decision or finding id, or an ADR number in text a person reads; a plain answer holds none.
_Avoid_: Technical term, identifier

**Grilling level**:
The run's answer to its first question: *Functionality*, what the feature does and every higher-level decision; *Technical + functionality*, those plus the low-level detail and the Gate 1 walk; or *No grilling*.
_Avoid_: Depth mode, grilling depth

**Glossary**:
The one list of a repository's lasting terms, kept in the repository at its root: grilling looks the request's words up in it before its first question, never reading it whole, and a run adds each lasting term as it settles, signed off at Gate 1. A run's own ubiquitous-language section keeps only its run-local terms.
_Avoid_: Context file, dictionary, ubiquitous language

**Stale term**:
A glossary term the code no longer uses or now contradicts; the audit names each as a row, and the fundamentalist names one a feature leaves behind.
_Avoid_: Dead term, orphan term

**Glossary log**:
The history of each glossary term, added, changed or removed, with the run that did it; read one term or the newest few at a time, never whole.
_Avoid_: Changelog, term history file

**In-turn wait**:
A foreground `pilot wait-for` or `pilot wait` an agent repeats, `--timeout 2.5` each, while its own run is live.
_Avoid_: Poll, sleep loop

**Probe**:
The read-only command or read that measured a live fact, cited beside the fact in a plan.
_Avoid_: Spot check

### CI checks

**Check**:
One host CI result on one commit, `{ name, outcome: pass | fail | pending }`.

**Verdict**:
The commit's checks read as one state: `green`, `red`, `pending`, `none`, `unread`. A skipped or cancelled check judged nothing: with no real pass, or with a cancelled one left standing, the state is `none`.

**CI configured**:
The tree at the sha holds a GitHub Actions workflow file or a GitLab CI file.

**Check line**:
`checks <state> at <sha7>[: <names>]`, the one string every step prints and a gate2 carries; on `green` and `none` the names stand after `cancelled:` and `skipped:`.

**Unread**:
The host could not answer; never `green`.

**Repository's tools**:
What one repository uses to install and test: its package manager, its test command and its command for one test file, each read from its own git setting, its lock file or its project file, or not known.
_Avoid_: Toolchain, stack, toolbox

### Slice review

**Review contract**:
`skills/code-review`, the one text every reviewer preloads: what to flag, what not to flag, the rules to check, the spec, the report and the verify brief. It binds a reviewer's report, not a seam, so it is not an Interface block.
_Avoid_: Review checklist, report format

**Language reviewer**:
The one reviewer a slice gets for its language, named by `pilot reviewers`: one of the six dedicated ones, `pilot:language-reviewer` for every other language, or `pilot:database-reviewer` for SQL alone.
_Avoid_: Fallback reviewer, generic reviewer

**High-signal rule**:
The review contract's bar for a finding: report only what is certainly wrong whatever the input, or a quoted rule broken.
_Avoid_: Confidence threshold, nit filter

**Bug finder**:
`pilot:bug-finder`, the diff-only Opus reviewer of the whole feature, spawned once beside the principles review.
_Avoid_: Bug hunter

**Validator**:
A fresh child of the reviewer's own type that confirms or refutes one CRITICAL or HIGH row before it is fixed: per slice on a reviewer's blocking rows, and in the bug finder's sweep, at most three each.
_Avoid_: Verifier, filter agent

**Review row**:
One `Review:` trailer line per reviewer spawn, with its counts by severity, confirmed, refuted, fixed and argued, on the slice commit or on QA's feature-review commit.
_Avoid_: Finding trailer, review log line

### The deck

**Deck**:
The one long-lived local process per machine and its browser view on a fixed port. It is the only inbox.
_Avoid_: UI, dashboard, queue UI, MCP

**Item**:
One thing needing the user, optionally attached to a slice. Its kind is an open string: question, walkthrough, signoff and the gate kinds `gate1` and `gate2` each render their own way; a `signoff` is never a gate, and any other kind renders plainly and is never the user's next action.
_Avoid_: Ticket, todo, ticket, message

**Thread**:
The ordered messages inside an item. The pilot posts, the user replies, the pilot may push back, the pilot resolves.
_Avoid_: Conversation, comments

**Yours**:
The status-table column naming the user's next action for a slice, rendered from that slice's open item.
_Avoid_: Action, todo

**Store**:
The deck's threads and records on disk in the pilot's folder of the user's Claude home: a database beside a marker file. The daemon is its only writer.
_Avoid_: State file

**Marker**:
The small JSON file left under the old store file's name once the store is a database: version 5, where the threads are, and the deck numbers. A file of that name that holds a real deck wins over the database.

**Take-over**:
Moving a JSON store file that holds a real deck into the database, at the daemon's start or the first save, never on a read.
_Avoid_: Migration, which is a version upgrade of the JSON store file

**Write-back**:
`pilot store write-back`: the database written out as the version 4 JSON store file and its machine file, so the previous version opens it.

**Owner (media)**:
The ticket a media file belongs to, or the item itself when it has no ticket; its files sit in one folder of the store's media folder and go at its close unless kept.
_Avoid_: Uploader, poster

**Descriptor**:
`{id, type, name, bytes, url, ms?}` on a message or item, the only trace of a media file in the store.
_Avoid_: Attachment record, media entry

**Media**:
A picture, recording, sound or other file attached to a thread; the bytes sit in the store's media folder, and the message carries only a descriptor.
_Avoid_: Attachment, asset, upload

**Download-only file**:
Media of kind `file`, one the deck cannot show, such as a PDF, a ZIP or a program: stored as it came and only ever downloaded.
_Avoid_: Binary, other file

**Kept media**:
The media shown on the owner's Gate 2 thread, kept 90 days past the owner's close; the rest goes at the close.
_Avoid_: Archived media, saved media

**Recording**:
An MP4 an agent attaches to show a run, held to the recording limits on length, size and count.
_Avoid_: Screencast, capture

**Expanded view**:
One picture or video of a thread in front of the dimmed page, with an arrow to the one before and after it.
_Avoid_: Lightbox, full screen

**Chip**:
The reply box's row for one dropped file: its name, size and state, with Remove or Retry.
_Avoid_: Attachment row, file tag

**Bundle**:
The one file `pilot store export` writes and `pilot store import` reads.
_Avoid_: Archive, which is the month archive (`deck.archive-YYYY-MM.json`)

**Root**:
A named absolute directory of this machine (`home`, `drive-c`, `/`, or one given with `--root`).

**Stored path**:
`@<root>/<rel>` with `/` separators, never `..`; what the store holds for a path.

**Machine file**:
The file beside the store holding its machine-bound state plus root overrides; a bundle never carries it.

**Portable part**:
The store-dir entries a bundle may carry, nothing else.

**Deck number**:
`D‹n›`, minted once for a working-directory path from a monotonic counter in the store and never reused; kept in the store alone, shown nowhere and never written.
_Avoid_: Run id, tab index

**Tab name**:
What a tab reads: its repository's name, plus only what a clash with another open tab needs, a parent folder or the worktree in brackets.
_Avoid_: Deck name, feature name

**Bar line**:
A question body's `Bar: <class> — <why>` line, where the class is one of `schema`, `trust`, `api` or `data`; a stamped poster's blocking question without one is refused.
_Avoid_: Bar tag, cost label

**Stamped poster**:
A post whose `author` the deck-author hook set; hooks over HTTP, the deck itself and tests are unstamped.
_Avoid_: Agent post, signed post

**Standard step**:
A step the user is often given, kept once per machine as a name, one line of wording and the parts that may change; an agent names it and the deck writes it out.
_Avoid_: Step template, canned step

**Blocked step**:
A `Blocked:` question on a ticket; it recommends `Skip it` only when every segment of its command is check-only, else it is a debt step.
_Avoid_: Denied command, stuck step

**Debt step**:
A blocked step whose command would leave work owed if skipped: it offers `I ran it` alone, has no default, and its ticket stashes.
_Avoid_: Unskippable step, hard block

**Run card**:
A question an agent posts on purpose for a command it can't run itself: it shows the whole command, its program and folder, and a Run button only the user presses. It takes no default. Not a Blocked step, which auto mode refused.
_Avoid_: Command card, suggested step

**Stash**:
The deck's move of a ticket stuck on an unanswered blocking item off its lane: `paused` set, `live` cleared, its items left open; the last answer resumes it at the head of its stage.
_Avoid_: Park, shelve

**Deck skip**:
A blocked step the deck closed with its default; the step was not run.
_Avoid_: Auto-skip, timeout

**Defaultable**:
An open item the deck will answer by itself at 20 min.
_Avoid_: Expiring, auto-answered

**Plain question**:
An open question that is not blocking: a gate1 or signoff posts over it, and its Sign off waits for it.
_Avoid_: Soft question, non-blocking ask

**Press set**:
The open questions a gate's Sign off waits on, as `gateHolds` reads them: a gate2's blocking items, a gate1's or signoff's plain questions too.
_Avoid_: Hold list, blockers

**Roster**:
The agents live for a deck, observed from their tool calls by the context guard hook and held in the daemon's memory; live means a tool call within the liveness window.
_Avoid_: Agent list, registry, process table

**Default agent**:
The agent a fresh pilot starts on a thread, stored when the thread is posted. It locks nothing: the owner is still whose the replies are.
_Avoid_: Owner, assignee

**Delivery**:
The moment `deck_wait` gives the user's reply to the session that asked, recorded on the reply as `deliveredAt`.
_Avoid_: Hand-off (that is the context sense)

**Hand-off**:
A session passing its work to a fresh one at the context guard's mark: a pilot's is one `handoff` item, a crew agent's (stashing its work and returning so a fresh agent finishes the slice) one `crew-handoff` item, each keyed by its item id across its trace rows; never the deck's delivery of a reply.
_Avoid_: Delivery, handover, checkpoint

**Outcome**:
The one bucket a pilot hand-off falls in on the Hand-offs panel: failed if any `failed` row, else let go if any `letgo`, else completed if `resolved`, else open.
_Avoid_: Status, result

**Token figure**:
The `tokens` field of a hand-off's `posted` trace row: the handing session's context count when it was posted, recorded by the deck, never passed by an agent.
_Avoid_: Usage, context size

**Early**:
A hand-off whose token figure is under the guard's advisory mark (`marksFor(null).advisory`).
_Avoid_: Premature

**Rate**:
The Hand-offs panel's data: hand-offs per local day with their outcomes and crew count, the totals, crew hand-offs per ticket, and the newest hand-offs.
_Avoid_: Frequency, stats

**Reason code**:
A short lower-case literal from a fixed set on a trace row, checked by `step`; never deck or user text.
_Avoid_: Why, message, cause text

**Held row**:
A `held` trace step: a turn end that declined to clear this session's posted hand-off, with its reason code. It does not advance the hand-off.
_Avoid_: Decline step, skip row

**Held**:
Of a thread or a deck's home: in the Rune window's memory, ready to draw on a press without the daemon. Not a Held row, a turn end's trace step, nor a Held lane, a lane with a live ticket.
_Avoid_: Cached, preloaded

**Load**:
One pass of a Rune window over every open thread, in parts, that brings it only what changed since its Mark; it makes a thread Held.
_Avoid_: Sync, refresh, prefetch

**Mark**:
The view worker's own count, given to a window with each Load, that says which threads the window already has. Not a read mark, nor a Stamp, which is Rune's.
_Avoid_: Cursor, version

**Kept pane**:
A side pane Rune draws again without building it again, until something it reads changes. Kept is of what is drawn, Held of the data behind a press.
_Avoid_: Cached pane, held pane

**Stamp**:
A region's number in Rune, raised only when its data differs, that tells a Kept pane when to be built again. Not a Mark, which is the worker's.
_Avoid_: Version, hash

**One-shot read**:
The look's `turn` or `cleared` deck read, as against the 30 s wake poll.
_Avoid_: Poll, wake read

**Slow read**:
A `deck_read` the deck handled in over 1 s, or one met with an event-loop delay over 1 s; it leaves one line in the deck's log.
_Avoid_: Timeout (that is the client giving up)

**Deck event**:
The name of what a message the deck writes by itself reports (`landing-short`, `default-taken`, `replanned`), stored on the message as `event`, one per message; the thread's state, the hook's notice and `pilot wait` are all worded from it.
_Avoid_: Message type, notification

**Deck note**:
A deck message with no event this deck knows, stored before events or by a newer deck; its label says nothing is owed.
_Avoid_: Untagged event, plain message

**Quiet message**:
A deck message stored with no `seq`, as `replanned` is: it wakes no session and holds no turn, and is seen at the next read of its thread. The word is about one message here; a crew kind's quiet is the live window its agent may go without a tool call.
_Avoid_: Silent message, muted message

**Waking message**:
A deck message with a `seq`: handed to its owner once, and it holds the owner's turn until answered.
_Avoid_: Alert, ping

**Deck pause**:
The user's stored, deck-wide stop on new work: while it is set no lane refuses and no lane line names a next ticket, and work in hand and the user's replies go on as before.
_Avoid_: Stash (that is one ticket's), hold, freeze

**Idle**:
A repository's pilot with no live main-lane ticket and no live co-pilot, as `/api/record` serves it in `idle`; its clock is the repository's newest posting, reply or resolve, never the session's turns.
_Avoid_: Quiet (that is a crew kind's live window, or a deck message that wakes nobody), asleep, inactive

**Idle limit**:
How long an idle pilot keeps listening before it lets go: 60 minutes, the prompt-cache hour, or `PILOT_IDLE_MINUTES` in the daemon's environment.
_Avoid_: Timeout, idle timeout

**Let-go time**:
The moment an idle pilot lets go, its newest activity plus the idle limit, served as `idle.letGoAt`. Activity is an item's posting, reply or resolve, or a session's start in the repository (a rejoin keeps its first start); a pilot wait's deadline is the sooner of its timeout and this.
_Avoid_: Deadline, expiry

**Idle hand-off**:
The `handoff` item `pilot handoff --idle` posts at the let-go time, carrying the owed threads and the lanes and marked by an idle stamp, so the session lets go instead of being re-prompted.
_Avoid_: Idle handoff record, sleep item

**Let go**:
An idle session's end at the let-go time: the hand-off mod clears the context with no prompt submitted, and nothing listens until a wake.
_Avoid_: Exit, shutdown, sleep

**Wake**:
A reply on a let-go repository that the hand-off mod's look claims once: it clears the idle stamp and the lane hands the idle hand-off to a fresh context, whose own wait takes the reply.
_Avoid_: Restart, resume, ping

**Ticket**:
A deck item of kind `ticket`: a spec-shaped text (title and body) the user has agreed to, stored on a directory's deck until a run takes it as its argument. Read-only on the tab, oldest first, the head marked next.
_Avoid_: Queue entry, job, backlog item

**Unsized ticket**:
A ticket before Gate 1. It carries no slice count, and the Tickets tab reads "sized at Gate 1"; its size is the signed plan's.
_Avoid_: Estimated ticket, rough size

**Ticket state**:
A ticket's colour on the deck, written by the store alone: red is planning (posted, or live and being grilled, up to Gate 1), yellow is implementing (the co-pilot's lane), green is concluding (from `need` to the closing report). Red before green, as in red/green TDD (ADR 0147).

**Stage**:
Planning, implementing or concluding: a ticket's state, called by its word. The prose says the stage and leaves the colour implied (ADR 0151).
_Avoid_: Phase, colour (in prose)

**Lane**:
What holds one ticket of a stage: `planning` and `concluding` are the main deck's, one live ticket each, and `co-pilot` is the co-pilot's (ADR 0151).
_Avoid_: Slot, main lane

**Waiting on you**:
A ticket with an open thread whose next move is the user's, its own or that of a ticket it starts after; worked out each time it is shown, never stored. A landed ticket with only human steps left is not one.
_Avoid_: Blocked, pending

**Starts after**:
The tickets that must land before this one is built, stored on it as `startsAfter` and set by `deck_ticket after`.
_Avoid_: Depends on, position

**Reminder**:
A deck thread that says what to check, why and when: after a number of days or of finished tickets. Only the deck writes one, and closing it cancels it.
_Avoid_: Schedule, timer, alarm

**Follow-up**:
The reminder one final sign-off carries, as its `Follow-up:` line; signing off approves it.
_Avoid_: Next step, to-do

**Held lane**:
A lane with a live ticket, or for `co-pilot` a live co-pilot's ticket. The Status tab's selector lists these.
_Avoid_: Busy lane, open lane

**Chain hand-off**:
The `handoff` item the daemon posts when a run's record finishes with "closing report posted" and a ticket is open; the hand-off mod clears the session on it and the fresh session starts the head ticket. Never a headless session.
_Avoid_: Launch, spawn, auto-start

**Main deck**:
The pilot session in a repository's own checkout: it carries a ticket through planning to Gate 1 and one through concluding, one live in each of its lanes, and never takes an implementing ticket.
_Avoid_: Mode, primary session

**Open session**:
A registered pilot session whose process is still up, which `pilot update` refuses on. It is working with a sign of work, that is a landing in flight, an agent with no end or a live co-pilot in its repository, else idle; in doubt it is working. `pilot stop` closes the idle ones.
_Avoid_: Live run, active session

**Session window**:
The `claude` process that started a session's deck client; `pilot stop` ends it, never its process tree.
_Avoid_: Terminal, parent process

**Co-pilot**:
The subagent (`pilot-co-pilot`) the main session spawns to carry one implementing ticket through steps 4 to 8; one per main session at a time.
_Avoid_: Builder, sub-deck, worker

**Yellow lane**:
The `co-pilot` lane's agents: the co-pilot and its children, three levels below the main session, holding the `yellow` half of the budget.
_Avoid_: Sub-deck, holder, background session

**Report**:
A deck item of kind `report`: a run's closing report, listed in its own section and left open after the session moves on so the user can reply to it later.
_Avoid_: Summary, closing item, walkthrough, Audit report

**Standing kind**:
An item kind (`ticket`, `report`) that is never the user's next action: shown in its own section, never in the waiting list, never holding a turn at the Stop gate.
_Avoid_: Passive item, note

**Standing lander**:
The one deck-started `pilot-lander` process live in a repository: it lands every due gate2 there in turn, ends 55 minutes after its last move, and speaks to the pilot only by `Needs attention:` (ADR 0285).
_Avoid_: Landing session, lander subagent, per-press lander

**Helper thread**:
The one long-lived thread of the deck that starts its programs, so no start holds a page; the main thread asks it and is told the pid, the exit and any error.
_Avoid_: Spawner, worker pool

**Limit wait**:
The 15 minutes after the Claude usage limit refused an agent the deck started, in which the deck starts none of its own; a refusal is not a failed try, and the Tickets list says when the next one is.
_Avoid_: Backoff, cooldown

**Stop moment**:
When a ticket landed, was closed, was parked or was paused, the latest of them; from it the deck counts the wait before it stops the ticket's dev servers. A walkthrough closed later has the deck look again.
_Avoid_: End time, release

**Agent's mark**:
`CLAUDECODE=1` in a process's environment, which every process an agent starts from Claude Code carries; the deck never stops a server without it.
_Avoid_: Tag, session id

**Summons**:
The deck starting one headless `pilot-explorer` in a steps thread's repository on a user reply from its own page, handing it the reply once it runs. It may run any command; common slips are blocked, a guard and not a lock (ADR 0300). At most one per thread and two per deck.
_Avoid_: Launch, wake, spawn the explorer

**Screenshot helper**:
The short-lived headless Claude a press on "Get screenshots for me" starts when no testing agent waits on that walkthrough. It has a browser held to the walkthrough's own page and nothing else, and owns no thread.
_Avoid_: Screenshot agent, picture bot

**Pass**:
A thread handed to another agent on the deck, named under the user's replies it covers. A message from one agent to another off the deck is not one.
_Avoid_: Hand-off (that is a session's), forward, reassign

**Review walkthrough**:
A walkthrough with `slice` set, or posted by QA, asking the user to look at built work; the deck refuses a command step in one and a `url` whose address the body does not name. Not a wizard stage, which keeps its commands.
_Avoid_: Procedure, test script, wizard stage

**Owed step**:
A Human step neither struck by the pilot nor ticked by the user; a steps thread and its card say `<n> of <m> owed`.
_Avoid_: Open step, pending step, todo

**Strike**:
The pilot's mark on a recorded Human step, with a one-line why: the step stays in the run record, never reaches the steps thread, and is listed under the closing report's `Steps struck:`.
_Avoid_: Delete, remove, cross out

**Tick**:
The user's mark on one step of a steps thread, stored as its `done` time; it can be undone and closes nothing, Done staying the thread's one close. Not a usage Window's interval.
_Avoid_: Check, complete, verify

### The audit

**Audit**:
One on-demand pass over one repository producing one audit report. Never per run, never a fix.
_Avoid_: Friction section, health check

**Auditor**:
`pilot-auditor`, the Opus agent that runs the audit, measures in the scratch worktree and judges.
_Avoid_: Explorer, reviewer

**Scratch worktree**:
The detached worktree outside the repository the auditor measures in and removes.
_Avoid_: Slice worktree, sandbox

**Area**:
One measured concern, briefed by one area file of the audit skill; `open` is the auditor's area for what no named area covers.
_Avoid_: Category, check

**Row**:
One finding with the command that measured it and its output, saving per run, fix, effort and spec text.
_Avoid_: Issue, item

**Audit report**:
The ranked rows plus cost and what went unmeasured, saved in the deck store and posted as one `audit` item that waits for picks.
_Avoid_: Report

**Offer**:
The `question` beside the depth question asking whether to run the audit: on a repository's first piloted run, then every 20 hand-offs. Never an audit started unasked.
_Avoid_: Prompt, nag

**Pick**:
The user's typed reply of row ids on an audit report; the only words that post a `ticket` from it.
_Avoid_: Selection, approval

**Security sweep**:
The on-request, codebase-wide security pass over one repository, on the upstream's unit review: `/pilot:security-sweep`, driven by `pilot:security-sweeper`, ending in one final report outside the repository. Never per run, never a ticket.
_Avoid_: Security audit, full audit, unit review

### Run analytics

**Transcript**:
One JSONL file in Claude Code's projects folder, a session's or a subagent's. Read for numbers, never for text.
_Avoid_: Log, history

**Counted message**:
One `message.id`, however many entries it was streamed across. Tokens are counted once per counted message.
_Avoid_: Entry, line

**Agent usage**:
One `agentId`'s counted messages across every session of the run, with its role, model, tool calls and duration.
_Avoid_: Agent file, session usage

**Bucket**:
Where an agent usage is counted: a slice, `design`, `feature`, `pilot` or `unattributed`.
_Avoid_: Group, category

**Needle**:
A slice's branch or worktree from the run record, looked for in an agent's brief to choose its bucket.
_Avoid_: Pattern, keyword

**Price table**:
Dollars per million tokens by model and token kind: the shipped defaults, overridden per model by the user's file. It gives an API-equivalent cost, never a bill.
_Avoid_: Rates, billing

**Stopper kind**:
One row of the stopper ledger `pilot stoppers` recounts, C1 to C9: what stopped an unattended run, with its source, the one event time the window filters, and its minutes rule.
_Avoid_: Ledger row, stopper row

### Usage telemetry

**Usage log**:
The usage JSONL file in the deck's store: append-only, one line per half-hour window, written by the daemon.
_Avoid_: Telemetry file, metrics, history

**Window**:
The half-open interval `[from, to)` a line's tokens were counted over.
_Avoid_: Period, bucket, tick

**Store snapshot**:
The deck's one frozen copy of the store in memory, shared by every reader; a save replaces it, sharing every unchanged thread.
_Avoid_: Snapshot (the status line's usage state), cache

**Draft**:
The editable view `readDeck()` gives over the store snapshot; it copies only what is edited, and saving it writes only that.
_Avoid_: Clone, transaction

**View pool**:
The deck's one worker thread that builds each `GET /api/view` request off the main thread, answering 503 when it stops or hangs.
_Avoid_: Thread pool, view job

**Store needs a writer**:
What the view pool's read-only worker reports for a store that needs a migration or a recovery; main does the write once and the view request goes again once.
_Avoid_: Read-only error

**Echo**:
A reply the Rune deck shows in its thread the moment it is sent, before the daemon has stored it.
_Avoid_: Optimistic reply, pending reply

**Hide all**:
The Closing reports button that takes every listed report off the panel, in this browser only; nothing is sent to the deck and the threads stay open (A1).
_Avoid_: Mark all seen, Clear

**Snapshot**:
The status line's usage state as read when a line is written, dated by that file's modification time.
_Avoid_: Reading, status

**Logging switch**:
The file `pilot logging on|off` writes and every log the deck keeps reads. Off means nothing is recorded, then or afterwards.
_Avoid_: Flag, setting, opt-out

**Measured spend**:
A repository's summed tokens over a period of the usage log.
_Avoid_: Cost, usage, budget

**Closing report data**:
The `report` field of a run record in the deck's store. The Markdown item is the closing report itself.
_Avoid_: Report file, summary

### The package

**Toolbox**:
The vendored single-purpose reviewers and skills the crew loads. Never orchestration.
_Avoid_: Library, plugins, dependencies

**Vendored file**:
A file copied from ECC or mattpocock-skills, carrying a provenance header and a row in the vendoring ledger at the repository root, marked verbatim or adapted.
_Avoid_: Dependency, import, fork

**Re-sync**:
The manual act of comparing vendored files with upstream and choosing what to take.
_Avoid_: Update, upgrade, pull

**Install prompt**:
The text a friend pastes into Claude Code to install the package; Claude does the rest.
_Avoid_: Setup script, installer, bootstrap

**Declaration**:
An `enabledPlugins` entry at project or local scope saying a repository needs a plugin.
_Avoid_: Keep list

**Plugin report**:
`pilot plugins`'s table: every plugin that loads in a repository, its scopes, source, static cost and evidence.
_Avoid_: Plugin audit

**Plugin proposal**:
The one Yes / Change question posted at planning while a repository has no plugin list: scoped adds and drops, each with its cost.
_Avoid_: Plugin cleanup

**Reset**:
What empties a session's full context: a compaction, which keeps the session, or a clear, which starts a fresh one.
_Avoid_: Restart, wipe

**Left size**:
The tokens of the first main-thread model call after a compaction, read from the transcript; never Claude Code's own figure, which leaves out the fixed part.
_Avoid_: Post tokens, size after

**Compaction mark**:
The stamp saying that a hand-off's session is being compacted rather than cleared, with that session's id and the compaction's number. While it is fresh, five minutes, no other session is handed that hand-off.
_Avoid_: Compact flag
