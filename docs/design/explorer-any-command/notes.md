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
