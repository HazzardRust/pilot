# explorer-any-command: design notes

Facts gathered before the plan. The user chose "Any command, common slips blocked" on `itm_56959eb0f47f`; the plan is `architecture.md`.

| Fact | Shown by |
| --- | --- |
| The shell is denied on purpose: `--tools Read,Grep,Glob`, `Bash` in the deny list, `--permission-mode dontAsk` | `deck/explorer-summons.mjs`, `deck/headless-start.mjs`, ADR 0278; session ac8825fe: "No such tool available: Bash" |
| Glob and Grep outside the repository folder are refused: no allow rule names them | sessions ac8825fe, 74597063 |
| Only an open steps thread the explorer owns starts one, on a reply from the deck's own page | `deck/server-routes.mjs:264`, `deck/explorer-summons.mjs:128` |
| With `Bash` allowed under `dontAsk`, `rm -rf` outside the repository runs | probe 2026-12-22, throwaway folder |
| Deny rules stop `git -C <repo> push origin main` and `cat` of a denied file, not `git push --all` or a `node -e` read | same probe |
| `--restricted` drops the user's and the project's allow rules: `pilot budget` and `gh pr list` ran without it, refused with it; an `--allowedTools` rule still holds | probe 2026-12-23: `claude -p [--restricted] --model sonnet --tools Bash --allowedTools "Bash(git status *)" --permission-mode dontAsk`, cwd the shared checkout |
| Claude Code runs some read-only commands with no rule at all: `git rev-parse HEAD~1` ran with and without `--restricted` | same probe |
| The timer ends the parent only (`child.kill()`); `killTree` in `hooks/lib/platform.js` ends the tree | read, not run |
| The child runs as the user and its deck client reads `deck.secret`, so the file cannot be kept from it | `deck/client.mjs:151` |
| A pull-request rule on the pilot branch would refuse `pilot land`, which pushes its merge there | `scripts/sync.mjs:160` |

Probe 2 (2026-12-23, L4 rules, no `--restricted`): `pilot land x` and `pilot sync x` refused although the user allows them.

## S2 behaviour 3, the live run: red on Windows (2026-12-24, at c49cddd9)

The user pressed Run it (itm_7394e8075d16). The run used the slice's own `summonExplorer`, an 80 s limit and `sleep 271` run through Bash.

- At the limit the explorer, its helper programs and both `bash.exe` ended, and the thread got its "was stopped after 5 minutes" line.
- `sleep.exe` (28256) was still running 5 s later. Before the limit it was already outside the explorer's tree: its parent, 34136, was in no listing of that tree. So a stop by parent pid (`killTree`) does not reach it. Likely cause, not confirmed: how Git Bash starts a program.
- So spec 5 is not met on Windows, and the line on the thread is wrong for such a command. S2 needs a fix before it is integrated. `stopTree` in deck-never-blocks calls the same `killTree`.

Earlier tries ended in 1.6 s because `deck/testUtils.mjs` points HOME and USERPROFILE at an empty folder, so the child found no pilot plugin. The script now passes the real home to the child.

Script: `C:/Users/jrylk/.claude/pilot/live/explorer-any-command-s2/run.mjs`. Set `S` to a new folder holding `store`, `home` and a git `repo`, and set `REAL_HOME` to the user's home.

## S2's stop on Windows, the cause and the change (2026-12-25)

Cause, by the implementer's probe: Git Bash starts a program through a short-lived copy of itself that then exits, so the program's Windows parent is dead and `taskkill /T` cannot reach it. Each start now carries its own `PILOT_EXPLORER_START` mark, and the stop also ends every process holding exactly that mark.

Not reached, both tried: a program started with a cleaned environment, and a native Windows program that outlives the one that started it. So the line on the thread now says a separate program may still be going. *Assumed*, by the pilot: it changes the signed wording of E9, and Gate 2 lists it.

## S3, added: a finished stop looked failed (2026-12-25)

The live repeat at f7103e9c left 0 processes, yet the thread got the "could not be stopped" line. Git Bash's `grep` crashes on a Windows program whose environment sits in a large block of memory, for as long as that program lives. S3 retries until 30 s, and leaves out an unreadable program that ran before the start, or whose own starter still runs and holds no mark. Any doubt still gives the cautious line. Two live runs after it: 0 left, the "was stopped" line.

S3 also denies the two forms the security review found: a push to a pilot branch named `pilot`, and `gh pr -R <repo> merge`.
