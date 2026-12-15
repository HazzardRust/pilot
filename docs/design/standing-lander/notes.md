# standing-lander design notes

- Probe 1 (2026-12-13, CLI 2.1.346): `claude -p "Reply with the single word ok." --model sonnet --output-format json --max-turns 1` in a scratch dir → `usage.cache_creation.ephemeral_1h_input_tokens` 31190, `ephemeral_5m_input_tokens` 0. A top-level `-p` process writes the 1-hour cache.
- `claude --help` (2.1.346): `--restricted` drops Bash/PowerShell/WebFetch unless `--tools` names them, and ignores user, project and local settings files; managed settings and `--settings` still apply. Unproven: plugin MCP servers and hooks under it (S2 behaviour 1).
- steps-thread-explorer (#241) at origin 397493be is not on the base `feat/deck-shows-every-ask` 32e6ab2c; `deck/explorer-summons.mjs` is the start this run folds.
- Questions on the ticket: itm_36fda1047a7d (A1, posted by the pilot), itm_e9cfa72998b3 (A3, pilot), itm_03ddf29873ec (A7, pilot), itm_3296e3772ebe (A8, architect). Merge thread itm_6a18d6365770: none.
- A deck-started lander is not a subagent, so itm_3ae4d030158b's cacheTtl key does nothing for it.
