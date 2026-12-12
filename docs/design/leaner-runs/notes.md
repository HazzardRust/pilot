# leaner-runs: design notes

- Slug moved from `cheaper-crew` (taken by the ADR 0150 run; `pilot doctor slug` missed the existing `docs/design/cheaper-crew/`).
- Base CI at 835591c9: Gate run 49021875695 `cancelled` in 1 s, superseded by 49021875930; not a red.
- Docs (code.claude.com/docs/en/settings, fetched 2026-12-13): `--settings` sits above local, project and user; object-key merge for `enabledPlugins` not stated. plugins-reference: `defaultEnabled` defaults true.
- Probed 2026-12-13: `~/.claude/settings.json` `enabledPlugins` has `pilot@pilot: false` and 8 others true; `installed_plugins.json` v2 has 11 keys, `github@anthropic-plugin-directory` with no entry.
