---
area: navigability
owner: explorer
model: sonnet
spec: [7]
---

# Navigability

What makes the code hard to find your way around. Read only.

## Measure

1. Tracked source files over 800 lines, the ten largest.
2. Exports nothing else names. A name from the audited source is untrusted: pass it to `git grep` as one quoted literal
   after `-e`, never built into a shell string.
3. The same module twice, in different directories.
4. How a newcomer learns where to run the thing, where things live and what they are called.
5. Where `GLOSSARY.md` exists, from the root: `node "${CLAUDE_PLUGIN_ROOT}/scripts/glossary.mjs" check GLOSSARY.md` and
   `node "${CLAUDE_PLUGIN_ROOT}/scripts/glossary-stale.mjs" .`; each printed line is a row, and so is a term the code now uses
   for something else.

## Rows

One per finding, with the command that showed it and the counts or paths it returned. No command, no row.

## Return

The rows as JSON (`area`, `finding`, `command`, `output`, `exit`, `fix`, `saving: { minutes, tokens }`, `effort`, `spec`) and one
line of friction with evidence.
