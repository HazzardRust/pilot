# leaner-runs: design notes

- Slug moved from `cheaper-crew` (taken by the ADR 0150 run; `pilot doctor slug` missed the existing `docs/design/cheaper-crew/`).
- Base CI at 835591c9: Gate run 49021875695 `cancelled` in 1 s, superseded by 49021875930; not a red.
- Docs (code.claude.com/docs/en/settings, fetched 2026-12-13): `--settings` sits above local, project and user; `enabledPlugins` not on the folder-trust list; `extraKnownMarketplaces` applies after trust. plugins-reference: `defaultEnabled` defaults true. sub-agents: `mcpServers`, `hooks` ignored for plugin subagents; no `plugins` field.
- Probe 2026-12-13, Claude Code 2.1.346, `claude --model haiku --output-format stream-json --verbose -p <prompt>` from a scratch dir, init event read:
  - no `--settings`: 49,533 tokens, 113 skills, 407 tools, user's 8 + 8 extras.
  - `{"enabledPlugins":{"vercel@anthropic-plugin-directory":false}}`: 43,261, 72, 145.
  - all 8 user plugins false: 36,812, 45, 105; the 8 extras stay.
  - `{"enabledPlugins":{"pilot@pilot":true}}`: 58,232, 144, 483.
- Extras: `~/.claude/plugins/synced/<account>_<org>/` (cowork-plugin-management, mcpmarket-me, teach-me); `~/.claude/plugins/store/cc-plugin-*` (built-in). 7 claude.ai connectors in every scenario.
- `claude plugin disable --help`: `-s, --scope <scope>` user, project, local; `-a, --all`; `--json`.
- First cut (812cbf0d) superseded at the user's re-cut: deny list plus keep list was a patch; the user asked for declared enablement.
