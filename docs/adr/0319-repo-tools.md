---
status: proposed
date: 2026-12-28
tags: [install, tests, integrate, landing, security, agnosticity]
supersedes: []
superseded_by: []
paths: [scripts/repo-tools.mjs, scripts/install-packages.mjs, scripts/integrate.mjs, scripts/sync.mjs, scripts/test-ledger.mjs, scripts/evidence.mjs, deck/lineage.mjs, deck/doctor.mjs]
---
# One module knows a repository's tools

We decided that one module, `scripts/repo-tools.mjs`, answers how a repository installs, tests and runs one test file,
and that a test fails when any other script names a package manager, a test runner or a lock file. Pilot was built
around npm: the rule for the test command stood in two places and read `package.json` before the repository's own
setting, and four scripts each decided whether to install. The precedent is `deck/host.mjs` and its bar.

The answer comes from the repository's own git setting, then its lock file, then its project file. Otherwise pilot
refuses and names the setting to make. It never falls back to npm.

A command is one of the module's fixed texts, a script name from `package.json`, or a setting read from the
repository's own `.git/config`, with no includes and no environment. A tracked file only picks among fixed texts, and
none of its words enters a command. This keeps ADR 0110's rule: the merge commands an install allows still take no
shell text from an argument. `pilot tools` prints the commands and runs nothing.

A green run is proof only for the command that ran. Before, any green `npm test` stood for a full run of whatever was
asked, which would have let a landing through untested once a setting came first.

We rejected a repair at each place, which misses the next one; reading the tools from CI files, which hold commands
for another machine; and settings filled in by hand for every repository.

**Consequences**: a repository whose `package.json` has a test script and whose `pilot.test` is also set now runs the
setting. Every repository not on npm runs its tests once more after the update, since its recorded command changed.
