# session-start-deck-wait: design notes

- Lane hook timing, 2026-12-05, scratch home, `node hooks/session-handoff.js` with `{"cwd":"C:/x/nowhere","source":"startup"}`: dead port 116/145/140 ms; stub deck answering `{items:[]}` / `{record:null}` 157/117/128 ms.
- Refused connect to a closed 127.0.0.1 port: Node `http` 6/1/1 ms, `fetch` 9/2 ms (`err.code` vs `err.cause.code`, both `ECONNREFUSED`).
- handoff-trace hunks in `deck/test/run-look.test.mjs`: `@@ -19,8` (imports) and `@@ -590,6 +591,156` (appended); in `deck/run-look.mjs`: `turn`, `cleared`, `look` only.
