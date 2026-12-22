---
name: edge-cases
description: How the architect searches every spec line for its edge cases and writes them as the plan's `### 2.1 Edge cases` table, and how QA reports each row. Use when writing or reading a plan's §2, or when QA runs a plan's edge cases.
---

# Edge cases

A plan names its edge cases before Gate 1, so the user signs the cases as well as the happy path.
An edge case is a way a spec line meets an input or a state at its edge. "The user" in a row is
whoever meets the case: a person on a screen, or an agent on an agent-facing surface such as a
tool's refusal or a script's output.

Search every spec line in §2 through each category below. A category that yields nothing for a
line yields nothing; a line no category touches goes on the `None found:` line.

## Categories

1. **unsupported input**: a value, file or shape the line was not built for.
2. **at and past a limit**: the bound itself, and one past it.
3. **empty**: nothing given, a blank field, a table with no rows.
4. **repeated**: the same action or entry twice, a double press, a duplicate id.
5. **interrupted mid-action**: a closed window, a killed process, a lost connection partway.
6. **failure halfway**: one step done and the next one fails, leaving a partial state.
7. **more than one at once**: two sessions, two decks, two writers on one file.
8. **old data or an older version**: a record written before the change, a peer still on the old release.

## The row

Each case is one row of the table under `### 2.1 Edge cases`, inside §2, so the PR a gate1 opens
carries it. `scripts/edge-cases.mjs` reads the columns by their header names:

| # | Spec | Category | Case | Where it shows | What it says | What they can do next | Slice | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |

- **#**: `E1`, `E2`, … in order, each id once.
- **Spec**: the spec line or lines it tests.
- **Category**: one of the eight above.
- **Case**: the input or state, concrete enough to set up.
- **Where it shows**, **What it says**, **What they can do next**: the feedback, none empty. "Nothing
  shows" is a valid answer when it is the intended one; a blank cell is not.
- **Slice**: the `S<n>` in §8 that builds it.
- **Evidence**: `test` or `look`, nothing else.

check-slices and the deck's gate1 refuse a gap and name the row and column, for example
`E3: "What it says" is empty`, `E2 is given twice`, `E3: S9 is not a slice in §8`.

QA runs each row where the feature runs and reports it as an `E<n>` row of its checks table.

## None found

Under the table, one line names each spec line with no case, then the categories tried:

```
None found: 1, 3, 7; categories tried: empty, repeated, more than one at once.
```

The numbers before the first `;` are read; ranges (`11-13`) count. A plan with no case at all still
writes the heading and this line. A spec line neither in a row nor on this line is refused.

## Worked case: several sessions, several decks

The status line read one shared file, `~/.claude/context-usage-state.json`, written by every
session, so with several open the last writer won. No plan listed that case. The user's question
that would have caught it:

> "where does it source the values from when multiple session are open? multiple decks?"

That is the seventh category asked of one spec line. Three of the rows status-line-truth's §2.1 then
carried, in this table's shape:

| # | Spec | Category | Case | Where it shows | What it says | What they can do next | Slice | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E1 | 1 | more than one at once | Two pilot sessions in one folder | each deck tab and each status line | its own session's ctx | nothing to do | S2 | test |
| E2 | 2 | at and past a limit | A limit 1 s past its reset | the deck header | "unknown" | wait for the next reading | S1 | test |
| E3 | 1 | old data or an older version | Old and new plugin versions writing the file at once | the deck header | no figure, never a wrong one | update the plugin | S2 | test |
