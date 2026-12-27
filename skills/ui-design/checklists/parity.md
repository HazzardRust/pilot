# parity

The surface against its reference. For looks, the reference is the slice's `Picture:`; with none, the one `DESIGN.md`
names; with neither, ask for one before judging. For functions, it is the running screen the plan copies or changes,
and that screen's code, never the plan's list alone: the list can have missed one. Walk the looks region by region, the
picture beside the capture, at the same size and in the same mode; a pair from `pilot look pair` shows both.

| Check | How to probe | Pass |
| --- | --- | --- |
| Reference named | Read the slice's `Picture:` lines, or `DESIGN.md` where it has none. | A reference is named for each screen the slice changes. |
| Layout regions | List the reference's regions (header, navigation, content, side panel, footer), then find each in the capture. | Each region is present, in the same place and proportion, or the difference is written in `DESIGN.md`. |
| Spacing and alignment | Compare the gaps and edges inside each region. | Spacing comes from the token scale and edges line up as in the reference; no region is cramped or loose beside it. |
| Type scale | Compare each text role (title, heading, body, label, caption) region by region. | Sizes, weights and line heights follow the reference's hierarchy through the tokens. |
| Colour and contrast | Compare each region in light and in dark. | Roles match the reference's (surface, accent, muted, danger), and text keeps a readable contrast in both modes. |
| Density | Count what each region shows at the reference's size. | The surface shows about as much as the reference; nothing the reference shows is hidden behind an extra step. |
| Functions | Open the reference in each state and press every control, then read its code for the rest; with no way to run it, read its code alone. Try or read each function in the build. | The build has every function of the reference, or the plan's §2.2 gives it to another slice or leaves it out with a reason. |
| Gaps written down | List every difference the walk found. | Each is fixed, or written in `DESIGN.md`'s known gaps with why. |

## Function rows

These lines are the one addition to the review contract's report. Write one per function, below the findings table and
above the verdict line, for each id on the slice's `Functions:` line and each function of the reference that the plan's
§2.2 does not list:

```
Function: F2: built: <where seen>
Function: unlisted: Ctrl+K moves to the search box: missing: <where the reference has it>
```

A `missing` one is also a HIGH finding in the table. One that §2.2 gives to another slice, or leaves out with a reason,
is not missing.
