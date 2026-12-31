---
name: pilot-ci
description: When CI runs on a piloted run's branches, which crew step waits on it, which wait blocks, and how a `pilot checks` line reads. Read by path by the co-pilot, QA and the lander at their CI step; not for any other agent.
disable-model-invocation: true
metadata:
  origin: hazzard
---

A landing waits on CI once, QA's wait before the gate2, and once more after a conflict, for the resolved merge. Every other wait runs in the background and blocks
nothing: `pilot integrate` merges over a `red` tip when the merge passes its tests here, and its line names the
failed checks. `pilot land` refuses a tip
whose checks are not `green` (or `none` with no CI configured). A wait after an integrate reads the
`ubuntu-latest` leg alone; the co-pilot's one full wait on the tip and QA's read every leg.

## When CI runs

The workflow names here are pilot's own repository's. In another, `pilot checks` reads whatever checks it has.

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
| before posting the gate2 | QA | `pilot checks <sha> --wait` | yes | `agents/pilot-qa.md:233` |
| after a landing put a resolved merge on `feat/<slug>` | lander | `pilot checks <sha7>`, then `deck_wait` of at most 5 minutes, in turn | no | `agents/pilot-lander.md` step 4 |

The lander never passes `--wait`: one lander serves the whole repository, and a second conflict goes to the user after
15 minutes. It says `Land again` on `green`, and `Needs attention:` on `red`, on a `none` that names jobs, or 45
minutes after the gate2's `landing.at`. `pilot land` reads the checks again either way.

## Reading the line

`pilot checks` prints one line, `checks <state> at <sha7>[: <names>]`, at most 600 characters and then `and <n> more`, and exits with its state.

| state | exit | it means | the step does |
| --- | --- | --- | --- |
| `green` | 0 | at least one check passed and none failed, is running or was called off; `skipped: <names>` lists the ones that did not run | reads the skipped names, then carries on; QA posts the gate2 with the line as `checks` |
| `red` | 1 | a check failed or ran out of time; the names follow | the row reads `failed gate: <line>`; slices still integrate, and the fix must be in before the landing |
| `pending` | 4 | a check is still running when `--wait` ran out | background: nothing; QA: sends its addressee the line |
| `none` | 5 | no check on the sha yet | passes only with no CI configured or no host |
| `none … skipped: <names>` | 5 | every check was skipped, so nothing was tested | never passes; gets a real run, below |
| `none … cancelled: <names>` | 5 | a check was called off before it answered, and did not pass in another run | never passes; a newer commit's checks, or a real run, below |
| `unread` | 6 | the host did not answer | never passes; QA sends its addressee the line |

## A real run where the jobs were skipped

The Gate skips a draft PR into `feat/<slug>`, on every push, so its line stays `none … skipped: gate, floor`. For a real
run, start one on the branch, `gh workflow run gate.yml --ref <branch>`, on all three systems. A workflow that takes no
such start runs once the user marks the PR ready. Then read the line again: a job that passes makes it `green`, the
skipped ones still named.

## Sources

- `.github/workflows/gate.yml`: its `on:` and the `gate` job's `if:` (drafts, `all-os`, the OS matrix).
- `.github/workflows/ci.yml`: its `paths:` and the `rune-deck` job's `if:`.
- `scripts/checks.mjs`: `checksAt` (the verdict), `checksGate` (land's pass rule); `scripts/checks-cli.mjs` (exits,
  `--wait`); `scripts/integrate.mjs` (a `red` tip is named on the line and refuses nothing); `scripts/land.mjs` (`checksGate` on the
  tip); `deck/gate2-checks.mjs` (a gate2 is refused without `green` checks on its sha).
- GitHub, events that trigger workflows, `pull_request` activity types (`ready_for_review`, a draft's
  `github.event.pull_request.draft`):
  https://docs.github.com/en/actions/writing-workflows/choosing-when-your-workflow-runs/events-that-trigger-workflows#pull_request
