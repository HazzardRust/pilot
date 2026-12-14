# steps-thread-explorer: design notes

- Merge: none (itm_25d4e0121181); itm_f7cc175f6541 is the markdown renderer.
- The deck starts one agent today: `deck/session.mjs` `openPilot` (visible pilot window on Start). No headless start, no SDK, no `--resume` anywhere in deck/, scripts/, hooks/.
- Create threads (`agents/pilot.md:52`) reach a `pilot-explorer` only through a pilot turn, so they are not reused.
- Billing (A6), code.claude.com authentication / env-vars / headless / legal pages, 2026-12-08: precedence Bedrock/Vertex/Foundry > `ANTHROPIC_AUTH_TOKEN` > `ANTHROPIC_API_KEY` > `apiKeyHelper` > `CLAUDE_CODE_OAUTH_TOKEN` > profile > subscription login. In `-p` an `ANTHROPIC_API_KEY` is used without asking. `--bare` never reads the subscription login and is slated to become `-p`'s default: S2's argv must stay subscription-safe when Claude Code upgrades.
- Pass semantics: `addPilotMessage` carries only replies with no `deliveredAt` (`store-items.mjs:406`); thread-transfer L5 relies on the passer's SendMessage, which a `-p` child does not have. Hence L7/S3.
- `ownersTimeUp` gives an unhanded reply 30 s whatever is answered; the hand-off on `spawn` is what gives the explorer its 5 min (L6).
- Glossary: GLOSSARY.md:387 lists "Explorer" as an _Avoid_ word for the Auditor; this run names `pilot-explorer` in full and adds **Summons** (S2).
- Overlaps: thread-transfer (items.mjs `PASS_KINDS` line, store-items.mjs pass lines) lands first (A7); resume-handed-needs and bypass-discoverable share no file. `server-tools.mjs:437` (resume-handed-needs' file) changes behaviour for steps through `isRecord` with no edit.
