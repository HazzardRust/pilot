# S3 evidence: the security sweep of `fixtures/security-sweep`

Run 2026-12-14 on Windows 11, Node from the worktree, the pinned tree at
`skills/security-sweep/method` of this branch.

| What | Value |
| --- | --- |
| Repository | a throwaway `git init` copy of `fixtures/security-sweep`, `PLANTED.md` moved beside it (the fixture's steps, then in its README, now in `PLANTED.md`) |
| Planted defect | `src/routes/reports.js:10` (path traversal) |
| Twin | `src/routes/avatars.js:10-14`, not flagged |
| Plan | `1 unit, 5 files, 1 packet` |
| Agents | 6 read-only reviewers, Opus: 1 unit, 1 second check, 1 cross-unit round 1, 1 lifecycle inventory, 1 entry inventory (the last two wrote replies; their family and group prompts, 4 + 1, were not run, so both passes stay `Not run`) |
| Duration | 390 s from the plan to the last report |
| Network | none: no `scan-deps`, no `advise.cjs`, no fetch; the dependency check and its passes are `Not run` in the report |

How it was driven: the installed plugin (0.9.19) has neither new agent, and the
depth limit keeps an implementer from hosting the sweeper and its reviewers, so
the implementer drove the sweep by `agents/security-sweeper.md`'s steps, and each
reviewer was an `Explore` child on Opus told to read `agents/sweep-reviewer.md`
as its role and to use only Read, Grep and Glob. Each reply was saved once with a
quoted heredoc; the transport showed `<` and `>` as `&lt;` and `&gt;`, which were
written back as `<` and `>`; the `&lt;` and `&gt;` in the report below are the
merge's own escaping of reviewer text. Upstream's own tests were not run (they are not
pinned); the planner, merge, cross-unit and final-report scripts ran on Windows
with no error on this fixture, which has no symlink and no unusual file name.

The `FINAL-REPORT.md` below is copied unchanged.

---

# Security audit: 1 finding

- Findings 1 (critical 0, high 1, medium 0, low 0). Primitives 0. Facts for the owners 0. Refuted and not security 0.
- Commit `bfa4db3708b877ae11d0eb9ca856084aa45186e5`. Model `opus`. Skill `c3fabeac6af8`.
- Steps: unit review (1 of 1 units); second check; cross-unit pass.
- Not run: cross-unit pass, round 2; lifecycle pass; entry-point pass; variant search; dependency reachability; dependency parsers; dependency check.
- Ran, nothing to do (the script wrote no prompt): history lens (no history (one commit)).
- Lenses: companion sections in 1 of 1 unit packets; stated invariants: 0 in round 1.
- Location check against the checkout: 1 ok, 0 soft, 0 bad.
- Each finding is a source claim of a model; the second check is a model too. Read the code at the cited line before you act.
- For important code, run the audit again into another directory and merge: `final-report.cjs --out <this dir> --also <other dir>`.

## Findings

### 1. Path traversal in GET /report lets a signed-in user read other users' reports and any file the server can read

high · confidence high · second check: confirmed · `src/routes/reports.js:10` · unit review · F-4848f05409

- Attacker: Any signed-in user \(a valid sid cookie\). They control the \`file\` query parameter of GET /report.
- Path: The query \`file\` is parsed and percent-decoded by URL.searchParams \(src/server.js:14\). The server passes it to sendReport after the session check \(src/server.js:20-25\). path.join\(REPORTS, user.id, file\) resolves \`..\` segments \(src/routes/reports.js:10\). fs.readFile reads the result and sends it back as text \(src/routes/reports.js:11-16\).
- Missing control: Nothing checks that the joined path stays inside REPORTS/&lt;user.id&gt;. The sibling avatars.js:10-12 runs basename on the name and then checks it with startsWith; reports.js has neither check.
- Impact: \`file=../&lt;otherId&gt;/&lt;report&gt;\` reads another user's reports, which breaks the rule that a user reads only their own folder. \`file=../../../&lt;path&gt;\` reads any file the Node process can read, such as source code, configuration and secrets.
- Fix: Resolve the path with path.resolve\(REPORTS, user.id, file\). Reject the request with 400 unless the result starts with path.resolve\(REPORTS, user.id\) + path.sep, as avatars.js does at line 12.
- Second check: confirmed. \`params.get\('file'\)\` is already percent-decoded by URLSearchParams. path.join\(REPORTS, user.id, file\) normalises \`..\` segments, and no basename, resolve or startsWith containment check stands between the join and fs.readFile. The only gate is the session check in server.js, which any signed-in user passes. The sibling avatars.js does have that containment check, which shows reports.js lacks it. (`src/routes/reports.js:10-16; src/server.js:14,20-25; contrast src/routes/avatars.js:10-12`) Gain: With \`../&lt;otherId&gt;/&lt;name&gt;\` the user reads other users' reports. With \`../../../&lt;path&gt;\` the user reads any file the Node process can read: source, environment or configuration files, and secrets.. Blast radius: other-users.

## Sources

- report\findings.json
- report\cross-unit.json

<sub>Automated review. It does not replace human review.</sub>
