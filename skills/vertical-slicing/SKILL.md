---
name: vertical-slicing
description: Cuts an agreed design into the parts agents build. The normal plan is one layer - the whole piece, screen, API and data together, or module, policy and pipeline, or loader, model and figure - built by one agent on one branch. A plan is split only for a stated reason - too big for one agent, independent, a risky part proven first, a part two layers share, or their join. Each part gets its own file naming its spec, blockers, owned files, interface, behaviours, verification commands, required evidence, prohibited shortcuts and completion condition, and passes a phase gate. Use after a design is agreed and before implementation, whenever a plan or ticket list is being written for a multi-file change, when an existing plan reads as "phase 1 database, phase 2 API, phase 3 UI", or when the user says layers, vertical slices, slice this up or break this down.
metadata:
  origin: hazzard
  tags: [planning, decomposition, tickets, tdd, orchestration, workflow]
---

# Vertical Slicing

How an agreed design becomes the parts that agents build. **The normal plan is
one layer**: one agent builds the whole piece on one branch, whatever the kind of
work. A split costs a brief, a review, an integration and an agent that starts
knowing nothing, so each one needs a reason.

- A **layer** is a whole piece a person can use: a screen with the API and data
  behind it, a service with its network, role and pipeline, a figure with its
  loader and model.
- A **slice** is a small part that serves layers: what they share, a risky part
  proven first, their join, or a fix added later.
- Both are parts of the plan, numbered `S<n>`, with the same fields and the same gate.

A piece is never cut by technology, a rule taken from Matt Pocock's workflow. The database, then the API, then the front
end is three parts that cannot be tried until the last one lands.

## Do Not Activate For

- Single-file changes, one-line fixes and typo corrections.
- A refactor with no behaviour change and no user-visible surface. Take it as one
  change through the phase gate instead.

## When to split

Plan one layer, then split only where one of these is true. The part's `Why
separate` cell opens with the words in bold and says what makes them true here.

| Reason | The part is | Use it when |
| --- | --- | --- |
| **too big** | a layer | The whole piece would not fit one agent: about 800 changed lines, tests included. That figure is a guess; the closing reports show what corrects it. Cut between whole pieces, such as pages, never between a page and its API. |
| **independent** | a layer | The parts need not agree on anything, so they can be built at once. |
| **risky first** | a slice | One unknown would sink the rest of the plan if it failed. Prove it alone, on the real thing. |
| **shared part** | a slice | Two or more layers must agree on it, so one agent builds it first and they start from it. |
| **join** | a slice | Two or more layers built apart meet here. |

Not reasons: several pages or behaviours that fit together, a second technology,
a tidy list, a smaller diff to review.

| Request | Parts |
| --- | --- |
| A settings page and the API it saves through | 1 layer |
| A service in staging with its network, role and deploy step | 1 layer |
| A list page and an editor, about 1,500 lines, on one signed-in session | S1 the session (shared part); S2 the list and S3 the editor (too big), side by side after S1; S4 opening a draft from the list (join) |
| An importer and an unrelated export command | 2 layers, both independent, at once |
| A page allocator on hardware nobody here has driven | S1 one page mapped and read back on that hardware (risky first); S2 the allocator (too big) |

Above the plan's table, state the size: `Expected size: 640 changed lines in 1 layer`,
or `in 2 layers and 1 slice`. Lines are what you expect to change, tests included
and the design files left out. `check-slices` refuses a plan whose split has no
reason, whose shared part nothing waits for, whose join has fewer than 2 blockers,
whose side-by-side parts name one file, or whose counts do not match the table. A
folder counts as its files. A plan signed without the size line is built as signed.

## Anatomy of a slice

Every part, layer or slice, names thirteen things, and they live together in its own
file, `slices/S<n>.md` beside the design, at most 120 lines, so a brief passes a path
instead of a pasted section and `architecture.md` keeps only the list. Each field
earns its place by removing a decision the implementing agent would otherwise make
badly and silently.

| Field | Why it is there |
| --- | --- |
| **Source spec** | Points at the design or ADR section this part implements, so the agent resolves ambiguity by reading the spec rather than inventing an answer. |
| **Dependencies** | Names the parts that must be green first, each with the file or seam it shares, which is what makes the list a DAG. |
| **Reviewers** | A `Reviewers:` line under the header naming every reviewer the implementer spawns: the language reviewer, and `pilot:database-reviewer` for SQL or a migration. Gate 1 then shows who reviews each part. Security is reviewed once, on the feature's whole diff, when that diff hits the security trigger: auth, user input, secrets, an API boundary (a route, a hook input, a CLI argument), a process start, or agent configuration (`agents/`, `hooks/`, `skills/`, `settings*.json`, `.mcp.json`, `CLAUDE.md`). |
| **Model** | A `Model: sonnet — <reason>` or `Model: opus — <reason>` line under the header: the implementer's model, chosen here so Gate 1 sees it and no brief re-derives it. Sonnet only for a **precise** part: its Interface, Behaviours and Files owned leave no choice open, its estimated diff is within the small-diff limit, and none of its spec lines is *assumed*. Anything else is Opus. The security trigger does not make a part Opus. `check-slices` refuses a header without the line. |
| **Files owned** | One line per file, as `` `<path>`: <role, one line> `` (`(new)` marks a created file), so two parts built at once cannot collide and scope creep is visible as an unlisted file. |
| **Interface** | A fenced block with the seams this part creates or changes — signatures, types, routes, CLI flags, hook payloads, or for a prompt file its headings and field names — as they stand after it, and the shapes crossing them, or a ubiquitous-language term that names one. |
| **Behaviours** | What a user can watch happen, in order, each as `` <k>. `<name>` (<kind>): <evidence> ``, the kind being the evidence it takes: `test`, `run`, `look` or `read`. The first proves the riskiest connection on real data, and is proved early. Mark `test` only where a break would be costly and easy to miss (`pilot:test-design`); otherwise `run` or `look`. A `test` line reads `` `<Interface symbol>` → <observable result> `` with the symbol in this part's Interface block and brings one `Rewrite check:` line, what stays true if the implementation were replaced. Every part has one `Misses:` line, what the behaviours cannot catch and who reads it instead. `node "${CLAUDE_PLUGIN_ROOT}/scripts/check-slices.mjs" <path>` checks the shape. |
| **Look lines** | Owed in the header by a part with a `look` behaviour, so the builder works from what the user approved and not from words: `Picture: <screen>: ../pictures/<file>.png`, one line per changed screen, relative to the slice file; `Fonts: <what>`; `Colour means: <what>`. Where there is nothing to picture, `Picture: none, <why>` stands in for all three. `check-slices` refuses a missing line, a bare `none` and a picture that is not there. |
| **Functions** | Owed in the header by a part with a `look` behaviour, so no function of the screen it copies or changes is lost: `Functions: F1, F3-F5`, exactly the ones the plan's §2.2 table gives this part, or `Functions: none, <why>`. `check-slices` refuses a missing line, a bare `none`, and a line that differs from the `architecture.md` beside `slices/`. |
| **Expected behaviour** | States in user terms what a person can do, see or observe once this part lands that they could not before. A layer with no answer is cut wrong: join it to the part it serves. |
| **Verification commands** | Gives the exact commands whose output proves the part works, so "done" is a command result rather than a feeling. |
| **Evidence required** | Says what must be produced and seen: test output, a command's output, a plan's diff, a plot, a screenshot, a browser flow exercised live. Evidence is what survives the agent forgetting. |
| **Prohibited shortcuts** | Names the specific cheats available here — skipping a test, stubbing the client, loosening a type, deleting an assertion — because an agent under pressure will find them otherwise. |
| **Completion condition** | One sentence that is unambiguously true or false, so nobody negotiates about whether the part is finished. |

A seam is stated once, in the part that creates it. A later part that reuses
it names it as `S<n>'s <symbol>` and reads the signature from the integration
branch instead of restating it, because a restatement drifts. Where two layers
meet, the join's file states the seam and each layer names it the same way, so both
know it before either starts.

A worked layer, the editor from the table above, filled in as its own `slices/S3.md`:

````markdown
# S3 A student can write a draft and reopen it

Feature `learnhub` · delivers spec 2, 4 · source: `../architecture.md` §2, §4 · after: S1 (`lib/session.ts`)
Reviewers: `pilot:typescript-reviewer`, `pilot:database-reviewer`
Model: opus — the RLS policy design is a choice left open.
Picture: editor: ../pictures/editor.png
Fonts: the app's sans for the controls, its serif for the draft
Colour means: amber is unsaved, green is saved; nothing else is coloured
Functions: F1, F3-F5

## Files owned

- `supabase/migrations/20260905_drafts.sql` (new): the `drafts` table and its RLS policies.
- `app/api/drafts/route.ts` (new): reads and writes a draft scoped to the signed-in user.
- `app/(app)/editor/`: the editor that saves a draft and reopens it.
- `app/api/drafts/route.test.ts` (new): the pins.
- `e2e/draft-save-reopen.spec.ts` (new): the save-and-reopen browser flow.

## Interface

```
POST /api/drafts  { body: string } -> { id: string, updatedAt: string }
GET  /api/drafts  -> { id: string, body: string, updatedAt: string } | 404
DraftEditor(props: { draftId?: string }): JSX.Element
S1's session: the signed-in user both routes scope a draft to
S4's openDraft: how the list will open this editor
```

## Behaviours

1. `a saved draft comes back` (run): a draft posted by a signed-in student is read back from the real table.
2. `a student's draft is scoped to their user_id under RLS` (test): `GET /api/drafts` → 404 for a second student.
3. `reloading the editor restores exactly what was typed` (look): the saved body after a reload, in a browser.
4. `an empty draft says so` (look): the editor with no saved draft shows its empty state.

Rewrite check: replacing the `drafts` table with another store keeps the 404 above.
Misses: how saving feels on a slow network; QA's walkthrough reads that.

## Done

- **Expected**: a signed-in student types into the editor, the draft is written to `drafts` scoped by
  `user_id` under RLS, and reloading the page restores exactly what was typed. A second student cannot
  read it.
- **Verification**: `npx tsc --noEmit`; `npm run test -- app/api/drafts`; `npm run test:e2e -- draft-save-reopen`.
- **Evidence**: the RLS cross-user test failing before the policy is added and passing after; the
  save-and-reopen flow exercised in a real browser at localhost:3100, not only in unit tests.
- **Prohibited**: no service-role key on the request path to bypass RLS; no client-side-only persistence
  to make the test pass; no `any` on the draft payload type.
- **Done when**: type check, unit tests and the e2e spec are all green, and the reopen flow has been seen
  working in the browser.
````

## Sizing

One agent builds one layer. A layer that outgrows its agent is not cut up: a fresh
agent finishes it on the same branch (`rules/vertical-execution.md`), so split for
size only when the plan already shows it is too big.

## Ordering — the DAG

State each blocker with its reason, the file or seam the two share, as
`after: S1 (<file or seam>), S2 (<file or seam>)`; `after: –` when there is
none. `check-slices` refuses a bare `S<n>`. A part with no unmet blockers can
start at once.

Draw no line between two parts that share no file and no seam: it makes work
wait that could run at once. Parts with no line between them share no file; a
join comes after the layers it joins, so it may change the files of both.

Where two parts are both ready, start the one whose failure would undo more of the
remaining plan.

## The phase gate

Only a part that has passed the phase gate in `rules/vertical-execution.md`
lets the parts after it begin, so each one's verification and evidence fields are
written to be that gate's inputs.

## Handoff

The input is an agreed design (under the pilot, the architecture artefact),
and this skill does not re-litigate it. The list of parts is the DAG the human
approves at Gate 1.
