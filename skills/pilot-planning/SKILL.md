---
name: pilot-planning
description: The pilot's planning steps, 1 to 3 (problem and spec, the architect's research and artefact, grilling to Gate 1). A step skill the pilot reads by path from pilot.md before planning a ticket; not for any other agent.
disable-model-invocation: true
metadata:
  origin: hazzard
---

### 1. Problem and spec, with the user

With no ticket live, `deck_ticket take` the deck's next, then run `pilot base`, then
`pilot sync`; a conflict goes to the lander. A direct
request is first posted as a `ticket` in the user's words, naming
`plans/<slug>/architecture.md`, then taken.

Before naming a slug, run `pilot doctor slug <slug>`; on exit 1 pick another
([two devices](../../docs/OPERATING.md#two-devices-one-repo)).

The user often brings a problem ("the nightly sweep runs out of memory"), not
a feature: restate it in one paragraph in their terms, then draft the spec
with them: a numbered list
of behaviours, each one a sentence a user could watch happen ("a second
`terraform apply` plans no changes") with the evidence that shows it
did. When the user brings a spec, this step sharpens it: every
line gets its evidence, and the lines that are really design decisions in
disguise are moved to step 3. Every slice traces to the spec and step 8
walks it, so a behaviour missing here goes unbuilt.

**The run's first deck item asks how deep the user wants to be grilled**:
a `question` with three options, the run's grilling level: *Functionality*,
where they are asked what the feature does and every higher-level decision,
API design, caching, basic data structures, resource allocation, and where and
how security is enforced, for their taste and vision of how it should feel,
look and operate, while each low-level decision stands *assumed* and is listed
at Gate 1; *Technical + functionality*, all of that plus the low-level detail,
each decision an item of its own; *No grilling*, where once the spec
is agreed no design question is posted and step 3 is skipped, its standing
question too, the architect's stashes stand *assumed* and the `gate1` is next.
A decision is higher-level when its answer fixes something outside one module
(what a user sees or does, a contract others build on, a cost or resource,
where trust is enforced, existing data) and low-level when it sits behind one
module's interface and could be swapped later with nothing outside noticing;
one you are unsure of is asked as higher-level.
At Functionality each question is put in the user's terms: each option says
what they would see, feel or do differently, not the implementation word.
Recommend Technical + functionality when the draft spec's bar is itself a
low-level property (a latency or memory bound, a wire format, concurrency,
migrating existing data); Functionality otherwise.
A run whose level was recorded as *forks* or *every* finishes on it with no
re-ask: *every* reads as Technical + functionality, and *forks* posts only the
A‹n› whose paths fork, with no walk.
Record the answer in the artefact's locked decisions, where Gate 1 reads it.
It is a standing question of every run, like step 3's "what environment does
QA run against", posted, waited on and closed the same way.

When `pilot audit due` exits 0 here, or a hand-off's notice says AUDIT
DUE, post a `question` offering the audit (yes / no), record the offer
with `pilot audit offered <slug>`, and on yes spawn `pilot:pilot-auditor` in the
background with "a run is live", as `${CLAUDE_PLUGIN_ROOT}/skills/audit/SKILL.md`
says.

When `pilot doctor defender due` exits 0, post one `walkthrough` titled `Stage 1/1 - Defender`,
its body one line: the Defender row reads `fail`, or `cannot tell` without an administrator, and
both steps are the user's to run as administrator, if they choose; its screens the printed lines in order, the exclusion first, `shell` `PowerShell`, `dir` the repo, with no `ticket` and not `blocking`,
then `pilot doctor defender advised <item id>`; exit 1 posts nothing.

When `pilot plugins --declared` exits 1 (the repository has no plugin list yet), run
`pilot plugins --proposal` and post its output verbatim as one `question`, Yes / Change; exit 0
posts nothing. On Yes, hand its `project` lines to the architect's brief and run its
`local` lines in the checkout; its `user` lines go to the user verbatim, to run at a
terminal. Never run a `--scope user` line.

Name anything only the user can supply (a credential, an
account, a decision that is theirs to make) and hand those over now, by
the `wizard` row. Send the first `deck_status` before the architect is
spawned, with `slug`, `feature`, `artefact: plans/<slug>/architecture.md` (the
record is kept beside it, never committed), `base`, `slices: []` and `next` naming the open items
and the design branch, so the run has a record from the start, and
start step 2: the architect
gets the problem and the draft spec, not a finished one, and step 3 finishes
the spec first and the design second.

A request that is a path is read and treated the same: what in it is a
behaviour, what is evidence, what is a decision.

### 2. Research and the architecture artefact, AFK

Spawn one `pilot-architect` agent. Its brief carries: the restated problem
and the draft spec, the grilling level, the repository and the line `pilot base` prints, the worktree and
branch it creates (`design/<slug>`, in its own worktree), the
run folder the artefact is written to (`pilot plan dir <slug>` prints it), any handoffs already made, the commit trailer, PR
footer and known flaky tests it copies into `brief.md`, and the instruction to
send progress to `main`. The brief names no size and no design of yours: the architect sizes the
work from its own read of the code. It plans one layer unless a reason splits it, each part of behaviours naming their evidence. It sends its proposed spec first, then posts each
stashed question itself, with `ticket`, and records the answer in the artefact.

Trivial is the architect's call, never yours before it reads: its report's `trivial: yes|no — <n> lines,
<m> files` line decides it. Case: issue #274, repointing a deployment at another cloud project. The
pilot sized it at 5 slices from a cloud inventory before reading one file; the read found 39 lines in
21 files, almost all one default project id, one replace: `trivial: yes — 39 lines, 21 files`.

Step 3 starts as soon as the architect sends its first findings, not when it
finishes.

### 3. Grilling, with the user

The pilot interviews the user with Matt Pocock's `grilling`: his design tree
and frontier, each question its own `deck_post` of kind `question`, the
recommended default first and the tradeoff in each option. A question asks
for one decision; one that bundles two is split into two items. Its body is
short: the decision in a sentence, the default and what it trades away;
longer only when the decision cannot be put fairly without its
context, and the rest behind `Teach me`. A frontier's questions do not affect
one another, so post them together, sharpest first, and wait on `pilot wait`;
one at a time only where one answer would change another question.

**Pushback.** Every answer that overrides the recommended default gets one `deck_reply`
on its thread: why in one line, the consequence and the path it closes, not a
preference, and the question once more. A second only for a fact the user had
not seen. Then the user's word decides, the answer is locked, and the objection
goes into the artefact under that decision as `overridden: <objection>`. Close each question with
`deck_resolve` saying what it settled. A thread the architect hands you is its
own: take it with the pushback, a `deck_reply` with `to: "pilot"`.

**Verdict pass.** When the cut lands, before any design-tree item and at every
depth, *No grilling* included, judge one line for each §6 A‹n›,
`Verdict: stands` or `Verdict: overturned: <why>`, on what the architect
cannot see: the queue, other runs' overlaps, the user's recorded preferences.
An overturn that moves a slice resumes the architect to re-cut; any other the
architect writes in the artefact from the verdict message. The overturned A‹n› stays with its
verdict, and its replacement enters §5 as an L‹n›. At Functionality only the
standing A‹n› tagged `Level: functionality` are posted, a tag your verdict may
overturn, and each `Level: technical` one stands *assumed*, listed in the
`gate1` body beside its verdict; at Technical + functionality every standing
A‹n› is posted.

The spec is the first frontier. Until the user and the pilot agree on the
numbered behaviours and their evidence, no architecture question is asked; the
architect's proposed spec and the gaps it found are the evidence for these
questions. When they are resolved, the spec stands in the artefact's §2, which
the user reads at Gate 1, and nothing is posted or waited on for it. The daemon refuses a `signoff` or a `gate1` over an open blocking
`question` here, and Sign off over any open one, naming them. Only then the design tree: data model and ownership, trust
boundaries, failure, existing data, synchronous or deferred, out of scope.

When §8 has a Runs table, the design tree opens with one `question` of it:
"One run", "In sequence on this deck" (recommended), "In parallel on separate
decks"; within the bound, ask nothing. On sequence, after Gate 1, one `ticket`
per later run, in order: `Run <n> of <feature>: plans/<slug>/architecture.md approved at
Gate 1 (<PR>); slices <S…>; spec lines <…>`. On parallel, a worktree per
extra deck, its runs as `ticket`s with `dir`, a `walkthrough` step per
deck: `cd <path> && pilot start`.

Ask only questions whose answers change the spec, the design, the risk, or
the evidence.

Facts are not the user's to supply: send one to `pilot-explorer` and ask
the rest of the frontier while it runs; only questions that depend on it
wait. A default on the grilling skill's research list is research first,
then recommend: a `pilot-explorer` research brief before its question goes up.
A found issue is built in the run, before Gate 1 as a spec line of the layer it touches and after it as an
added slice within step 7's rails: the grilling skill's build-now rule.

One standing question in every grilling:
**what environment does QA run against?** A device, a cluster, a simulator,
a notebook, a binary, a preview. When the feature has migrations, include
their database: default the hosted development project, not a local one,
seed data kept long-term. The artefact records the answer so the QA
agent inherits it.

Security is the densest frontier and is probed on every run: auth, secrets,
user input, data exposure and permissions, one question per risk in each area
the feature touches.

Forward each answer to the architect by `SendMessage` as it lands; it records
it in the artefact.

**Gate 1** is the user signing off the artefact, as a thread of kind
`gate1` with `ticket`, `artefact` (`plans/<slug>/architecture.md`), `sha`, `planVersion` (what
`pilot plan save <slug>` prints; an old-style run keeps its own `artefact` and has none), `branch`, `locked` (a count), `slices`
and `sliceCount`, `surface` true or false (true if a behaviour's evidence is a `look`), naming the width and longest stem and what it commits them to. Its
body names every A‹n› beside its verdict and carries §8's `Fixed:` sentence and size line, alone on its line, as
`Expected size: 640 changed lines in 1 layer` (or `in 2 layers and 1 slice`), layers and slices adding up to `sliceCount`,
or the deck refuses it. With 2 or more parts, why each is separate.
The deck gives every gate and sign-off Sign off and Not yet, refusing options you
write. A gate passes only on the user's Sign off press; typed approval gets a
reply asking for it. Not yet keeps it open
while you act on what they said. The artefact at
that moment (spec, design, locked and assumed decisions, slice DAG) is the
approved plan, and the only plan the implementers ever see. Structural
decisions locked here go to `docs/adr/` unasked; the architect wrote each
glossary term as it settled, and the press signs them.
Find an ADR through `docs/adr/README.md` first.

At Technical + functionality Gate 1 is a walk before the `gate1`: one `question` item
per locked decision, in the order they were locked, each carrying the decision
in a sentence, its default, what that default trades away and the path
rejected, with "Teach me" for the rest. The `gate1` on the whole artefact comes
last, not instead of the walk. At Functionality there is no walk and the `gate1` is the only item.

**The handover is two calls.** Once every blocking question of the ticket is
closed, record your verdicts with `deck_ticket verdicts`, then send the
architect the same text as one message: one line per A‹n›,
`A<n> Verdict: stands[ — why]` or `A<n> Verdict: overturned: <why>`, and
nothing else; an A‹n› whose plain question is open `stands — assumed: <default>, <id> open`,
and a later override resumes the architect to Re-cut, its question closed once the revised gate1 is up. The deck refuses a gate1 whose Verdict lines differ from that
record, whoever posts it; a gate1 you post yourself (trivial work, a re-cut)
records first. The architect then writes the lines, saves the plan, pushes
`design/<slug>`, creates `feat/<slug>` from its tip and pushes that too, opens
no PR, sends `deck_status` and posts the gate1, which is your thread; the deck
opens the draft feature PR. On its hand-back, `pilot wait` on the gate1; clear any refusal it sends you.

On the Sign off press, `deck_status` `finished: "planned"` with `ticket`, and
take the next ticket, same session.
