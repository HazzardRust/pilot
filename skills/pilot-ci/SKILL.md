---
name: pilot-ci
description: When CI runs on a piloted run's branches, which crew step waits on it, which wait blocks, and how a `pilot checks` line reads. Read by path by the co-pilot, the pilot's short path, QA and the lander at their CI step; not for any other agent.
disable-model-invocation: true
metadata:
  origin: hazzard
---

A landing waits on CI once: QA's wait before the gate2. Every other wait runs in the background and blocks
nothing, since `pilot integrate` refuses all but a `Fixes:` slice at a `red` tip (its proof one of four: a test
file that fails at the tip under `pilot.fixproof`, that file edited with a `Reviewed-by` naming it, `suite`, `ci`) and `pilot land` refuses a tip
whose checks are not `green` (or `none` with no CI configured). A wait after an integrate reads the
`ubuntu-latest` leg alone; the co-pilot's one full wait on the tip and QA's read every leg.

## When CI runs

| Push or PR | Gate (`gate.yml`) | Rune deck (`ci.yml`, `deck/**`, `bin/**` paths) |
| --- | --- | --- |
| Slice branch pushed, no PR | no | no |
| Draft PR into `feat/<slug>` | no | no |
| Non-draft PR into `feat/<slug>` | yes, ubuntu | yes, Windows |
| PR into `<login>-pilot`, draft or not (the feature PR) | yes, ubuntu | yes, Windows |
| PR into `main`, draft or not | yes, ubuntu | yes, Windows |
| Push to `main` or `<login>-pilot` | yes | `main` only |

The Rune deck runs only on a diff under its paths. The legacy `pilot` branch triggers as `<login>-pilot` does.
macOS and Windows join the Gate for a PR labelled `all-os`, the weekly schedule, a dispatch, or once the
repository is public. A new push to a PR cancels that PR's run in progress.

## Waits

| step | who | command | blocking | file:line |
| --- | --- | --- | --- | --- |
| after each `integrated … at <sha7>` | co-pilot | `pilot checks <sha7> --wait --leg ubuntu-latest` | no | `agents/pilot-co-pilot.md:46` |
| once, at the last integrate, before the fundamentalist | co-pilot | `pilot checks <tip> --wait 45` | no | `agents/pilot-co-pilot.md:53` |
| the short path, after `pilot integrate` | pilot | `pilot checks <sha7> --wait --leg ubuntu-latest` | no | `skills/pilot-slices/SKILL.md:42` |
| before posting the gate2 | QA | `pilot checks <sha> --wait` | yes | `agents/pilot-qa.md:233` |

The lander waits on nothing: it reads the gate2's `checks` field, and `pilot land` reads the checks again.

## Reading the line

`pilot checks` prints one line, `checks <state> at <sha7>[: <names>]`, and exits with its state.

| state | exit | it means | the step does |
| --- | --- | --- | --- |
| `green` | 0 | every check on the sha passed | carries on; QA posts the gate2 with the line as `checks` |
| `red` | 1 | a check failed; the names follow | the row reads `failed gate: <line>`; the next integrated slice is its `Fixes:` slice, proved by one of the four forms |
| `pending` | 4 | a check is still running when `--wait` ran out | background: nothing; QA: sends its addressee the line |
| `none` | 5 | no check on the sha | passes only with no CI configured or no host |
| `unread` | 6 | the host did not answer | never passes; QA sends its addressee the line |

## Sources

- `.github/workflows/gate.yml`: its `on:` and the `gate` job's `if:` (drafts, `all-os`, the OS matrix).
- `.github/workflows/ci.yml`: its `paths:` and the `rune-deck` job's `if:`.
- `scripts/checks.mjs`: `checksAt` (the verdict), `checksGate` (land's pass rule); `scripts/checks-cli.mjs` (exits,
  `--wait`); `scripts/integrate.mjs` (a `red` tip takes only a `Fixes:` slice); `scripts/land.mjs` (`checksGate` on the
  tip); `deck/gate2-checks.mjs` (a gate2 is refused without `green` checks on its sha).
- GitHub, events that trigger workflows, `pull_request` activity types (`ready_for_review`, a draft's
  `github.event.pull_request.draft`):
  https://docs.github.com/en/actions/writing-workflows/choosing-when-your-workflow-runs/events-that-trigger-workflows#pull_request
