# process-records: QA and implementer process records

Ticket `itm_243f654672af` · base `hazzardrust-pilot` (e974b0a5) · audit rows F1, F5 · ADR NNNN

## Overview

- **What changes**: The crew instructions say how to find the real Windows process id of anything started from Git Bash. The run record keeps where the test deck lives.
- **Why**: Runs kept stopping or waiting on the wrong process, and a resumed check rebuilt its test deck's location from scratch each time.
- **What you'll notice**: Fewer lost calls and restarted decks; a resumed check picks up its running deck at once.
- **Can it be undone**: Two-way door; it touches instruction text and one optional record field, nothing a user stores.

## 1. Problem

Runs that start a deck or a long-lived helper from Git Bash take `$!` as its pid, which is the MSYS pid, and
lose calls stopping or probing the wrong process (deck-polish, yellow-agent, back-arrow, state-accents:
audit F1). A QA agent resumed on a parked ticket rebuilds its scratch deck's location from process tables and
prose, 4-6 calls each time (crew-waits, slice-estimates, deep-modules), because the run record holds only the
deck's URL, and in practice not even that (audit F5). The Rune co-pilot hit F5 live: the registry
`%TEMP%/pilot-scratch-<pid>.json` holds pid, port and dir, but nothing says which pid.

## 2. Spec

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | `agents/pilot-implementer.md` and `agents/pilot-qa.md` each carry one paragraph, beside "Stop only a process you started", saying `$!` in Git Bash is not the Windows pid, and that the pid to use is the one the process reports (a deck's `GET /api/health`, `pilot deck --scratch`'s `pid` line) or PowerShell `Start-Process -PassThru`'s `.Id`. | The text at path:line, 1 paragraph per file. |
| 2 | The same paragraph names the lookup by port, `Get-NetTCPConnection -LocalPort <n> -State Listen` `.OwningProcess`, and `pilot ps` for pilot's own processes. *practitioner: a Windows ops engineer, who trusts the TCP table over a shell's job table* | On a live scratch deck, that lookup's pid equals `/api/health`'s pid: 1 run, equal. |
| 3 | A pin test holds both paragraphs. | `scripts/test/process-records.test.mjs` red with either of the 2 paragraphs removed, green with both: 2 red runs, 1 green. |
| 4 | `deck_status`'s `qa` refs take `dir` (absolute), `pid` (integer > 0) and `command` (`pilot deck --scratch` and its flags, no shell metacharacter) beside `branch`, `worktree`, `url`, mirrored to `run.json`; a bad value is refused by name; `{branch, worktree, url}` alone is still accepted. | `deck/test/qa-resume.test.mjs`: the six refs stored and mirrored; at least 6 refusals naming their field; the three-field shape stored. |
| 5 | Once `pilot deck --scratch` prints, QA sends its addressee one `qa refs:` line (branch, worktree, url, pid, dir, command) before its next step, and the co-pilot or the pilot writes it with `deck_status`. | Pins on all three definitions; the QA run's `run.json` carrying the six refs. |
| 6 | A resumed QA probes the recorded `url`'s `/api/health` first: the recorded pid answering, it starts no deck; dead or another pid, it starts one with the recorded `command` and sends new refs. | Pin; live: a resume against a live scratch deck, `pilot ps` listing 1 scratch daemon before and after. |

## 3. Findings

- `deck/runs.mjs:393-403` `QA_REFS` is `{branch, worktree, url}`, all required by `reportObject` (`:318-330`);
  `:505` stores it; `deck/server-tools.mjs:478-482` holds `qa.worktree` to a worktree of the run's repository;
  `deck/tools.mjs:292` describes it as "QA's {branch, worktree, url}".
- Nobody writes `qa` refs: `agents/pilot-qa.md:168` says "Leave `deck_status` alone" and QA's tools grant none;
  `agents/pilot-co-pilot.md` and `agents/pilot.md` never say to write them; `agents/pilot.md:191` resumes QA
  "from that ticket's `qa` refs". 1 of 173 `docs/design/*/run.json` carries `qa` (archive-page).
- `bin/pilot.mjs:367` already prints `url`, `pid` (the daemon's own `process.pid`, a Windows pid), `dir`,
  `open`. `deck/scratch.mjs:30,143` writes the registry `{pid, port, dir}`; `stopScratch` (`:162`) checks health.
- `deck/scratch.mjs:56-58` `readRunRecord` runs `recordFields` on a seeded `run.json`, so a required new field
  would refuse every old `run.json` as a seed.
- `deck/procs.mjs:18-23` reads Win32_Process by CIM: pid, ppid, name, command line, age. No ports.
  `pilot ps` lists only processes it recognises as pilot's. Draft spec 2's "lookup by port" through it cannot work.
- Probe, 2026-12-03, Git Bash: `node … & p=$!` gave MSYS 151345; `/proc/$p/winpid` 23628 was `bash.exe`; the
  listener was `node.exe` 5372, its own `process.pid`, which `Get-NetTCPConnection` named. A first probe's winpid
  was node itself: `/proc/<pid>/winpid` is not reliable either.
- Size pins: QA in `scripts/test/qa-preview.test.mjs:86` (5314); the pilot in
  `scripts/test/measure-prompt.test.mjs:226` (12470, measured equal). Implementer and co-pilot have none.
- `agents/pilot-qa.md:51-58` already says a daemon's pid comes from `GET /api/health`.

**Seams**

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| QA refs (`deck/runs.mjs`) | `recordFields({slug, qa})` → `record.qa`; `deck_status({qa})` | the shape check of `QA_REFS`, the three new cells' checks; nothing to fold: deletion test keeps it (every writer would re-check) | in-process |
| Scratch deck (`deck/scratch.mjs`, `bin/pilot.mjs`) | `pilot deck --scratch` prints `url pid dir open`; `GET /api/health` → `{pid}`; `pilot deck --stop <pid>` | unchanged; the health probe is the liveness test spec 6 reads | remote but owned |
| Crew process prose (`agents/pilot-*.md`) | the paragraphs and the `qa refs:` line, read by pin tests | the pid rule, in 2 definitions only (audit scope) | in-process |

## 4. Ubiquitous language

- **MSYS pid**: what `$!` prints in Git Bash; never passed to `TaskStop`, `pilot deck --stop` or `Stop-Process`.
- **Windows pid**: the pid a process reports of itself, or the TCP table names for its port.
- **qa refs**: the record's `qa` object, `{branch, worktree, url, dir?, pid?, command?}`.
- **`qa refs:` line**: QA's one-line message carrying the qa refs to its addressee, who writes them.
- **resume probe**: `GET <url>/api/health` and its pid compared with the recorded one.

## 5. Locked decisions

- **L1** Grilling depth is `forks` (itm_d13b34905031): only questions whose paths fork the deliverable are posted; the rest stand assumed.
- **L2** The port lookup is `Get-NetTCPConnection`, not `deck/procs.mjs`: CIM's Win32_Process has no ports. Rejected: adding ports to `processTable`, a second reader nobody else needs.
- **L3** No `/proc/$!/winpid` advice: the probe in §3 named a bash wrapper. Rejected: teaching it with a caveat.
- **L5** The spec is §2's six behaviours (user, itm_3912cdd399f6). QA runs against a scratch deck on this Windows machine, started from Git Bash in QA's own worktree, never the user's deck on 4321; no migrations (user, itm_2337812ca56c). Since `agents/` changes, QA's standing rule adds one small real ticket under `claude --plugin-dir`.
- **L4** The F1 paragraph goes in the implementer and QA only, beside the shared stop rule, not in all 20 definitions carrying that rule. Rejected: the whole crew (no evidence of other roles starting processes).

## 6. Assumed decisions

- **A1** *assumed*: QA sends a `qa refs:` line and its addressee (co-pilot, or the pilot) writes it with `deck_status`. Tradeoff: one relay hop and a clause in `pilot.md`, raising the pilot pin. Rejected: granting QA `deck_status`, which breaks "the pilot owns the table" and needs a run QA has not got.
  Verdict: stands — QA has no deck_status today and the queue's itm_ddbd9b006a99 keeps author stamping per agent; one writer per record
- **A2** *assumed*: `dir`, `pid`, `command` are optional on write. Tradeoff: a writer can omit them; prose and the pin carry the rule. Rejected: required, which refuses every older `run.json` as a scratch seed (`deck/scratch.mjs:56`).
  Verdict: stands — 172 of 173 existing run.json carry no qa refs and must still seed
- **A3** *assumed*: `command` must read `pilot deck --scratch` followed only by its own flags and values, no `;&|$\`<>` or newline. Tradeoff: a hand-typed variant is refused. Rejected: free text, which a resumed QA would execute from a file anyone with the worktree can edit.
  Verdict: stands — a resumed QA executes the recorded command, so it is validated at the write

## 7. Out of scope

- The stop rule in the other 18 definitions; ports in `deck/procs.mjs`; a registry lookup command.
- Pin-history format in `measure-prompt.test.mjs` and `qa-preview.test.mjs` (itm_fc202cf9174b).
- The `author` line (itm_ddbd9b006a99), which also edits `agents/pilot-qa.md`.

## 8. Slices

Width 2; longest stem 2

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | The run record keeps the scratch deck's dir, pid and command (walking skeleton) | 4 | `deck/runs.mjs`, `deck/tools.mjs`, `deck/store-codec.mjs`, `deck/test/qa-resume.test.mjs`, `docs/adr/NNNN-process-records.md` (new) | – | typescript, security | [S1](slices/S1.md) |
| S2 | Implementer and QA name the Windows pid and the port lookup | 1, 2, 3 | `agents/pilot-implementer.md`, `agents/pilot-qa.md`, `scripts/test/process-records.test.mjs` (new), `scripts/test/qa-preview.test.mjs` | – | security | [S2](slices/S2.md) |
| S3 | QA records its scratch deck and a resumed QA reuses it | 5, 6 | `agents/pilot-qa.md`, `agents/pilot-co-pilot.md`, `agents/pilot.md`, `scripts/test/process-records.test.mjs`, `scripts/test/qa-preview.test.mjs`, `scripts/test/measure-prompt.test.mjs` | S1 (qa refs' `dir`, `pid`, `command`), S2 (`agents/pilot-qa.md`, `process-records.test.mjs`, the QA pin) | security | [S3](slices/S3.md) |

red team: S1's first behaviour against `deck/test/qa-resume.test.mjs:61` breaks: `refused({ ...refs, pid: 1 }, 'pid')` asserts today's refusal of `pid`; S1 owns that file and turns the line into `pid: 0` refused. `readRunRecord` (`deck/scratch.mjs:56`) re-checks a seeded `qa` through the same `recordFields`, so A2 keeps old seeds and S1's check covers new ones; no seam is half-built across two slices. S2 and S3 both raise the QA pin: S3 measures on S2's number, hence its `after`.

## 9. Acceptance evidence

1. `agents/pilot-implementer.md` and `agents/pilot-qa.md`: the pid paragraph read at path:line.
2. A scratch deck up: `Get-NetTCPConnection` on its port and its `/api/health` print one pid.
3. `node --test scripts/test/process-records.test.mjs`: green; red with a paragraph removed.
4. `deck_status` with six qa refs on a scratch deck: `run.json` shows them; `pid: 0` refused naming `qa.pid`.
5. QA's own run.json for this run, once its scratch deck is up: the six refs present.
6. A resumed QA against that live deck: `pilot ps` shows the same single scratch daemon before and after.

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 4 |
| S2 | planned | – | – | – | – | 1, 2, 3 |
| S3 | planned | – | – | – | S1, S2 | 5, 6 |
| QA and process records | planned | `feat/process-records` | – | – | S3 | 1-6 |
| S4 the artefact passes the vocabulary guard | added | `feat/process-records` | – | – | – | – |
