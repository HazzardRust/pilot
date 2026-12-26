---
name: pilot-ci
description: When CI runs on a piloted run's branches, which crew step waits on it, which wait blocks, and how a `pilot checks` line reads. Read by path by the co-pilot, QA and the lander at their CI step; not for any other agent.
disable-model-invocation: true
metadata:
  origin: hazzard
---

A landing waits on CI once, at QA's wait before the gate2. Every other wait runs in the background: `pilot integrate`
takes only a `Fixes:` slice at a `red` tip, and `pilot land` refuses a tip that is not `green` (or `none` with no CI configured).

## When CI runs

On a non-draft PR into `feat/<slug>`, on any PR into `<login>-pilot` or `main`, and on a push to either. A slice branch
with no PR gets none. PRs run Ubuntu; label one `all-os` for macOS and Windows.
## Waits

| step | who | command | blocking | file:line |
| --- | --- | --- | --- | --- |
| after each `integrated … at <sha7>` | co-pilot | `pilot checks <sha7> --wait --leg ubuntu-latest` | no | `agents/pilot-co-pilot.md` |
| once, at the last integrate | co-pilot | `pilot checks <tip> --wait 45` | no | `agents/pilot-co-pilot.md` |
| before posting the gate2 | QA | `pilot checks <sha> --wait` | yes | `agents/pilot-qa.md` |

## Reading the line

`pilot checks` prints `checks <state> at <sha7>[: <names>]`.

| state | exit | what follows |
| --- | --- | --- |
| `green` | 0 | carry on; QA posts the line as the gate2's `checks` |
| `red` | 1 | the row reads `failed gate: <line>`, and the next slice integrated is its `Fixes:` slice, proved by a test that fails at the tip, that test edited with a `Reviewed-by` naming it, `suite` or `ci` |
| `pending` | 4 | in the background, nothing; QA sends its addressee the line |
| `none` | 5 | passes only with no CI configured or no host |
| `unread` | 6 | never passes; QA sends its addressee the line |
