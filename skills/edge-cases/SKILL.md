---
name: edge-cases
description: How the architect searches every spec line for its edge cases and writes them as the plan's `### 2.1 Edge cases` table, and how QA reports each row. Use when writing or reading a plan's §2, or when QA runs a plan's edge cases.
---

# Edge cases

**The goal:** the user signs what happens at the edges as well as on the happy path. Try every spec line in §2 against each
category. "The user" is whoever meets the case, a person or an agent.

## Categories

1. **unsupported input**
2. **at and past a limit**
3. **empty**
4. **repeated**
5. **interrupted mid-action**: a closed window, a lost connection.
6. **failure halfway**: one step done and the next one fails.
7. **more than one at once**: two sessions, two writers on one file.
8. **old data or an older version**

## The row

One row per case under `### 2.1 Edge cases`, inside §2, with these headers exactly:

| # | Spec | Category | Case | Where it shows | What it says | What they can do next | Slice | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E1 | 2 | at and past a limit | A limit 1 s past its reset | the deck header | "unknown" | wait for the next reading | S1 | test |

`#` is `E1`, `E2`, … each once; Category is one of the eight; Slice is the `S<n>` in §8 that builds it; Evidence is
`test` or `look`. No cell is empty: "Nothing shows" is an answer when it is meant. check-slices and the deck
name any gap. QA runs each row and reports it as an `E<n>` row of its checks table.

## None found

Under the table, and required even when it has no rows, one line lists every spec line with no case (ranges count), then what was tried:

```
None found: 1, 3, 7; categories tried: empty, repeated, more than one at once.
```
