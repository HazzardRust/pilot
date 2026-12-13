# long-wait-cache: design notes

- 2026-12-13: the sum was run from a scratch copy of what S2's Interface specifies, over
  `~/.claude/pilot/calls/calls-2026-12.jsonl` (75,241 lines) and `calls-2026-11.jsonl`, with `deck/prices.json`.
  Output is in architecture.md §3. All subagent types had `cacheWrite1h` = 0 across both months.
- The pilot's planning figures came from treating each post-gap write as wholly avoidable. The previous call's prefix
  (`cacheRead + cacheWrite5m + cacheWrite1h + input`) bounds what a longer cache keeps, and the rest of a post-gap write is new content either way.
- Gaps over 60 min re-write under either lifetime, at 2x on the hour. Counted, not ignored.
- Docs read: code.claude.com/docs/en/prompt-caching ("Which TTL each request gets", "Choose the TTL yourself",
  "Subagents and the cache", idle compaction under "Compacting the conversation") and /sub-agents (`experimental` row).
- Probe as run by the pilot: see architecture.md §3 (a 330 s `node -e setTimeout` wait in place of `sleep 420`, rows read from `--output-format stream-json`). The proposal it was run from: a scratch plugin `ttlprobe` with `agents/probe.md` (haiku, Bash, `experimental: cacheTtl: 1h`,
  "run `sleep 420`, then reply ok"), and `claude -p --plugin-dir <dir> "Spawn ttlprobe:probe and relay its reply."`.
  Read its rows in the call log (agentType `ttlprobe:probe`) for cacheWrite1h, cacheWrite5m, cacheRead and gapMs, plus one run without the key for the baseline.
