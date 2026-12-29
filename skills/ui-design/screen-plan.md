# A plan with a screen: its picture and its functions

For the architect. The builder works from a picture the user approved, and from a list of every function the screen
has, so that nothing is lost because nobody wrote it down. Every plan has a `### 2.2 Functions` section. Where no
screen changes, it holds the one line `No screen: <why>`, and the rest of this page does not apply.

## 1. Open the reference

The **reference** is the screen the plan copies or changes. Start a test copy of its app the way the repository says,
filled with made-up data, never the user's own copy. For this, Bash may also start that copy, run `pilot look snap`
and `pilot look pair`, and stop the copy by its PID.

## 2. Take its picture

- One PNG per changed screen, `pictures/<screen>.png` in the run folder, at most 1 MB. Capture it with
  `pilot look snap` (this skill's `SKILL.md`, "Capture a running page"); in a project with no `surface.json`, a PNG from
  any tool will do.
- A screen with light and dark modes: capture both, then
  `pilot look pair <light.png> <dark.png> --out pictures/<screen>.png`.
- **A new screen, with nothing to copy**: draw one mock-up and post it as one `question` on the live ticket, the PNG in
  `files`: approve it, or say what to change. Settle it before Gate 1. The approved picture is that screen's reference;
  its functions are the ones the mock-up shows.
- Open every picture before you save it. It holds made-up data only: no name, no key, no path from this machine.
  Retake one that does.
- Commit the pictures under `docs/design/<slug>/pictures/` on your design branch, also when the plan itself is kept
  outside the repository; the run folder keeps its copy, which the slice files name.

## 3. List its functions

List the whole reference screen, for a copy and for a change to a screen that exists, not only the part that changes.

1. Open it in each state it has: empty, full, loading, failed, signed out, selected, each tab, each mode.
2. In each state press every control, and try the keyboard, hover, right-click, drag and scroll. Write down what each
   one does. Where `pilot look snap` opens a state by its route, that is enough to see it, and it shows no window. To
   press something on a web page, use the `mcp__plugin_pilot_chrome-devtools__*` tools, which can open a browser
   window; close its page when you are done. Anything else is driven by its own driver, on the copy you started.
3. Then read its code for what you did not meet: handlers, shortcuts, menu entries, states you could not reach.
4. List a control that does nothing when pressed too, as what it is, so that the user can say what becomes of it.
5. Last, go down each picture from top to bottom: everything drawn there, each heading too, is in some row. Then go
   through each state again, the failed one too: every control you can still press there is in some row for that state.
   Check that each row says only what you saw or read. Where it says more, go back and try the rest; never cut the row
   down to the part you tried.

What the screen shows is a function too: a count, a warning, an empty-state message. Write one row for each thing a
user can do or be told, in one table for all screens, straight under the heading:

```markdown
### 2.2 Functions

| # | Screen | Function | Seen | Built by |
| --- | --- | --- | --- | --- |
| F1 | home | Search filters the list as you type | screen, code `src/search.ts` | S1 |
| F2 | home | Ctrl+K moves to the search box | code `src/keys.ts` | S1 |
| F3 | settings | Export downloads a file | screen | left out: replaced by sync, spec 4 |
```

- One table only: never one per screen, and no heading between rows.
- `Screen` has no colon in it, and is the name its `Reference:` and `Picture:` lines use.
- `Seen` names `screen`, `code <path>` or both. Write `screen` alone where the code cannot be read; check that row
  against the running screen a second time.
- `Built by` names one slice, or `left out: <why>`. Never leave a function out silently: with no reason of the plan's
  own, build it.

## 4. Put both where they are read

Each slice file with a `look` behaviour carries these above its first `##`:

```
Picture: home: ../pictures/home.png
Fonts: <what>
Colour means: <what>
Functions: F1-F2
```

One `Picture:` line per screen the slice changes, and in `Functions:` exactly the ids §2.2 gives that slice. With
nothing to picture, `Picture: none, <why>` stands in for the first three, and `Functions: none, <why>` for the last.
A slice with no `look` behaviour that §2.2 names in `Built by` carries its `Functions:` line too.

The gate1 on `surface: true` carries, each on its own line of the body:

```
Fonts: <what>
Colour means: <what>
Reference: home: home.png, <what to copy>
Left out: F3 Export downloads a file, replaced by sync
```

- One `Reference:` line per changed screen, its PNG attached in `files` under that exact name. `, <what to copy>` may
  be dropped. A post takes at most 4 files: join more screens into one picture with `pilot look pair`, and name that
  file on each screen's line.
- `Reference: none, <why>` when there is nothing to picture; it stands for every screen listed.
- One `Left out:` line per function left out, so the user sees each one before signing.
