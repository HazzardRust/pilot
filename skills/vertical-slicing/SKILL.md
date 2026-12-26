---
name: vertical-slicing
description: Cuts an agreed design into the parts agents build. The normal plan is one layer, built whole by one agent; it is split only for a stated reason. Use after a design is agreed and before implementation, when a plan reads as "phase 1 database, phase 2 API, phase 3 UI", or when the user says layers, vertical slices, slice this up or break this down.
metadata:
  origin: hazzard
---

# Vertical Slicing

**The goal:** the fewest parts that can be built well, each one something that can be tried as soon as it lands.

A **layer** is a whole piece a person can use: a screen with its API and data, a service with its network and
pipeline, a figure with its loader and model. A **slice** is a small part that serves layers. Both are numbered
`S<n>` and gated alike. Never cut by technology (database, then API, then screen).

## When to split

**Plan one layer.** Each split costs a brief, a review and an agent that starts knowing nothing, so it needs one of
these reasons, and its `Why separate` cell opens with the words in bold:

| Reason | The part is | Use it when |
| --- | --- | --- |
| **too big** | a layer | One agent could not hold it: about 800 changed lines, tests included. Cut between whole pieces. |
| **independent** | a layer | The parts need not agree on anything, so they can be built at once. |
| **risky first** | a slice | One unknown would sink the rest. Prove it alone, on the real thing. |
| **shared part** | a slice | Two or more layers must agree on it first. |
| **join** | a slice | Two or more layers built apart meet here. |

Above the plan's table goes the size, on its own line: `Expected size: 640 changed lines in 1 layer`, or
`in 2 layers and 1 slice`, design files left out.

## Ordering — the DAG

Each blocker names the file or seam the two share: `after: S1 (<file or seam>), S2 (<file or seam>)`, or `after: –`. Parts that
share neither get no line between them, so they can run at once. `check-slices` refuses a gap here, in a split's
reason or in the counts, and names it.

## Anatomy of a slice

Each part is its own file, `slices/S<n>.md`, at most 120 lines, in the shape below.

- **Reviewers**: the language reviewer, and `pilot:database-reviewer` for SQL or a migration. Security is reviewed once, on
  the feature's whole diff, when it hits the **security trigger**: auth, user input, secrets, an API boundary (a route, a
  hook input, a CLI argument), a process start, or agent configuration (`agents/`, `hooks/`, `skills/`, `settings*.json`,
  `.mcp.json`, `CLAUDE.md`).
- **Model**: Sonnet only when the part leaves no choice open, is within the small-diff limit and rests on nothing
  *assumed*; else Opus.
- **Files owned**: one line each, `(new)` marking a created file. An unlisted file is scope creep.
- **Interface**: the seams this part creates or changes, signatures only. A seam is stated once, in the part that creates
  it; others name it as `S<n>'s <symbol>`.
- **Behaviours**: what a user can watch happen, as `` <k>. `<name>` (<kind>): <evidence> ``, the kind `test` (deterministic
  logic), `run`, `look` or `read`. The first proves the riskiest connection on real data. A `test` line reads
  `` `<Interface symbol>` → <observable result> ``, and any `test` line needs one `Rewrite check:` line, what stays true if the
  implementation were replaced. Every part has one `Misses:` line, what the behaviours cannot catch and who reads it instead.

`node "${CLAUDE_PLUGIN_ROOT}/scripts/check-slices.mjs" <path>` checks the shape. The parts and their order are
what the user approves at Gate 1.

````markdown
# S3 A student can write a draft and reopen it

Feature `learnhub` · delivers spec 2, 4 · source: `../architecture.md` §2, §4 · after: S1 (`lib/session.ts`)
Reviewers: `pilot:typescript-reviewer`, `pilot:database-reviewer`
Model: opus — the RLS policy design is a choice left open.

## Files owned

- `supabase/migrations/20260905_drafts.sql` (new): the `drafts` table and its RLS policies.
- `app/api/drafts/route.ts` (new): reads and writes a draft scoped to the signed-in user.

## Interface

```
POST /api/drafts  { body: string } -> { id: string, updatedAt: string }
GET  /api/drafts  -> { id: string, body: string, updatedAt: string } | 404
S1's session: the signed-in user both routes scope a draft to
```

## Behaviours

1. `a saved draft comes back` (run): a draft posted by a signed-in student is read back from the real table.
2. `a student's draft is scoped to their user_id under RLS` (test): `GET /api/drafts` → 404 for a second student.
3. `reloading the editor restores exactly what was typed` (look): the saved body after a reload, in a browser.

Rewrite check: replacing the `drafts` table with another store keeps the 404 above.
Misses: how saving feels on a slow network; QA's walkthrough reads that.

## Done

- **Expected**: a student's draft survives a reload, and no other student can read it.
- **Verification**: `npx tsc --noEmit`; `npm run test -- app/api/drafts`.
- **Evidence**: the RLS test red before the policy and green after; the reopen flow seen in a browser.
- **Prohibited**: no service-role key on the request path; no client-side-only persistence.
- **Done when**: the checks are green and the reopen flow has been seen working.
````
