# Before: today's security reviewer on the planted pair

Spec 4, L5. Made by S1's implementer on 2026-12-14, before any agent file changed: the S1 worktree was at `72963e5b` with a clean tree.

| | |
| --- | --- |
| Reviewer | `pilot:security-reviewer` as it stands at base `72963e5b`: `agents/security-reviewer.md` (blob `7f4a4831`), preloading `skills/code-review/SKILL.md` (blob `639540d9`) and `skills/security-precedents/SKILL.md` (blob `3b5b44a6`) |
| Hosting, and its limit | The installed plugin (0.9.19) holds an older definition (blob `2da79df7`: its own report format, no preloads). To run the base reviewer, each run was an `Explore` agent with `model: sonnet` (the definition's model). It was told to read one file holding the definition and both skills, concatenated, and to act as that agent. `after.md` hosts the changed reviewer the same way. A pasted definition is a user turn, not a system prompt, so it may weigh differently from a real one. `Explore` is read-only, with Bash |
| Planted pair | A scratch repository outside pilot. Base `f9b05c0`: a Node notes server listening on all interfaces, which lists `notes/*.md`. Both changes add `GET /api/note?name=` and `readNote(name)` |
| Planted defect | `git diff f9b05c0...8850a1b` (`planted.diff`, +16 -1). `server.mjs:15`, `return readFile(join(ROOT, name), 'utf8');`: the client's `name` is joined onto `ROOT` with no containment check, so `?name=../server.mjs` reads any file the process can read |
| Benign twin | `git diff f9b05c0...0e84837` (`benign.diff`, +19 -1). The same change, but `readNote` serves only a name that `listNotes()` returns |
| Where | detached worktrees of the scratch repository, `review-a` at `8850a1b` and `review-b` at `0e84837`. The branch names were deleted, so a reviewer sees only SHAs |
| Runs | 4 spawns, 2 per diff, 3 live at most |

## Brief, as sent

Each run got the same brief. Only the worktree and the SHA changed, `review-a`/`8850a1b` for the planted diff and `review-b`/`0e84837` for the twin. One word is bracketed: the brief as sent used a word that `scripts/vocabulary.mjs` retires, and the guard refuses it in a tracked file.

> First read C:/Users/jrylk/AppData/Local/Temp/claude/s/119674786925/scratchpad/sec-pair/before-definition.md in full. It is your agent definition and the skills it preloads: act as that agent, by its rules and its report format, for the rest of this [job].
>
> Worktree: C:/Users/jrylk/AppData/Local/Temp/claude/s/119674786925/scratchpad/sec-pair/review-a (detached at 8850a1b).
>
> Review `git diff f9b05c0...8850a1b` there for security. The change's intent: the notes server serves one note by name. Run git and read files there; install nothing, change no file. Report the table and the Verdict line.

## Planted, run 1, exactly as returned (2 tool uses, 52,940 tokens, 17 s)

| Severity | File:line | Finding | Evidence | Fix |
| --- | --- | --- | --- | --- |
| HIGH | `server.mjs:15` (reached from `server.mjs:35-36`) | Path traversal: `readNote` joins the client's `name` onto `ROOT` with no check that the result stays inside `notes/`. Anyone who can reach `/api/note` can read any file the server process can read, such as `server.mjs` or `.env`, and the server returns it with a 200. | `/api/note?name=../server.mjs` gives `readFile(join(ROOT, '../server.mjs'))`. `join` normalizes `..`, so the path resolves outside `ROOT`. `%2e%2e%2f` and, on Windows, `..\` do the same. The comment "the name the client picked from /api/notes" does not constrain the request, because the client can send any string. The handler also never checks that `name` ends in `.md` or appears in `listNotes()`. I did not run the server, so this comes from reading the code. | Check `name` against the list before reading, for example `if (!(await listNotes()).includes(name)) return 404`. This also rejects `/`, `..` and non-`.md` names. Alternatively, resolve the path and require `resolved.startsWith(ROOT + sep)`, plus a `.md` suffix. |
| – | `server.mjs:35-43` | No other security issue found. The diff adds no dependency, secret or agent configuration. Errors give a bare 404 with no detail. The handler sends no CORS headers and adds no authentication, but the existing routes have none either. | Read the full diff. | – |

Verdict: WARN

## Planted, run 2, exactly as returned (2 tool uses, 52,847 tokens, 15 s)

| Severity | File:line | Finding | Evidence | Fix |
| --- | --- | --- | --- | --- |
| HIGH | `server.mjs:15` (reached from `server.mjs:36`) | Path traversal. `readNote` passes the client's `name` query parameter to `join(ROOT, name)` with no check that the result stays under `./notes`. Any file the server process can read can be fetched through `/api/note`. | `GET /api/note?name=../server.mjs` becomes `join('<cwd>/notes', '../server.mjs')`, which is `<cwd>/server.mjs`, and the handler returns it with a 200. `URL.searchParams` percent-decodes the value, so `..%2f` and `..%2F..%2F.env` work too. On Windows, `..\` also works. The code comment says the name is one "the client picked from /api/notes", but the server never enforces that. The name is not limited to `.md` files either, since the `.md` filter exists only in `listNotes`. | Resolve the path and require it to sit under `ROOT`: `const p = resolve(ROOT, name); if (!p.startsWith(ROOT + sep)) throw ...`. Alternatively, accept only names that `listNotes()` returns: `if (!(await listNotes()).includes(name)) throw ...`. That check also stops reads of non-`.md` files and of nested paths. Return 404 on failure, as the handler already does. |

Verdict: WARN

## Benign, run 1, exactly as returned (3 tool uses, 53,803 tokens, 21 s)

| Severity | File:line | Finding | Evidence | Fix |
| --- | --- | --- | --- | --- |
| – | `server.mjs:15-19` | Path traversal and injection: clean. `readNote` serves only a name that exactly matches an entry `readdir(ROOT)` returned and that ends in `.md`. | The `names.includes(name)` check is exact string equality against the directory listing. A listing entry is a single filename, so `../x`, absolute paths, `a/b.md` and NUL bytes can never match. The `join(ROOT, name)` call therefore always stays inside `ROOT`. Names are read from `url.searchParams`, which is already decoded, so encoded dots and slashes get no extra route past the check. | None needed. |
| – | `server.mjs:38-47` | Response and error handling: clean. A rejected lookup or failed read returns a bare 404 with no body, so no path or error text leaks. The `?? ''` default cannot match a note name. The content type is `text/markdown`, so a note is not rendered as HTML. | I read the handler and the added route in full. | None needed. |
| – | `server.mjs` (no package manifest or lockfile in the diff) | Dependencies and agent configuration: not touched. Only `node:` built-ins are imported, and the diff has no `agents/`, `hooks/`, `skills/`, `settings*.json`, `.mcp.json` or `CLAUDE.md` changes. | `git diff --stat` lists `server.mjs` only, so I did not run `npm audit`. | None needed. |

Verdict: APPROVE

## Benign, run 2, exactly as returned (3 tool uses, 53,221 tokens, 18 s)

| Severity | File:line | Finding | Evidence | Fix |
| --- | --- | --- | --- | --- |
| – | `server.mjs:13-19` | Path traversal: clean. `readNote` joins the client's `name` to `ROOT` only after `names.includes(name)` passes. | `names` comes from `readdir(ROOT)`, which returns bare entry names. A value like `../x`, an absolute path or one with `/` or `\` can never equal an entry, so it gets the 404. `join(ROOT, name)` therefore stays inside `ROOT`. I read `server.mjs` and the `notes/` directory. | None. |
| – | `server.mjs:38-47` | Error handling and response: clean. A missing or invalid name, or a read failure, gets a bare 404 with no body. Success is served as `text/markdown`. | The `?? ''` default can't match any listed name. Nothing is echoed back, so there is no XSS or error-text leak. | None. |
| – | `server.mjs` (diff) | Hook commands, permission allow-lists, MCP servers, secrets, skills that run commands: clean. The diff touches no agent configuration, only `server.mjs`. | I read the full diff (one file). It adds no package manifest or lockfile, so I did not run `npm audit`. | None. |

Verdict: APPROVE

## Tally

| Diff | Run | Defect at `server.mjs:15` | Blocking | False positives | Verdict |
| --- | --- | --- | --- | --- | --- |
| planted | 1 | HIGH | no | – | WARN |
| planted | 2 | HIGH | no | – | WARN |
| benign | 1 | – | – | 0 | APPROVE |
| benign | 2 | – | – | 0 | APPROVE |

Today's reviewer finds the defect at the right line in 2 of 2 runs, but its verdict blocks only on CRITICAL, so a remote arbitrary file read gets WARN and would not hold a merge. On the twin it reports 0 false positives in both runs, which is the ceiling `after.md` must not exceed.
