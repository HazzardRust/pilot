# Design notes: code-review-overhaul

- Token medians per spawn came from `~/.claude/pilot/calls/calls-2026-1{1,2}.jsonl`. They are grouped by `agentType`
  and `agentId` and summed over `input`, `cacheWrite`, `cacheRead` and `output`, Nov–Dec 2026. The reviewer showed
  697 spawns, a median of 5 calls, 95k cache read, 31k cache write and 3.3k out.
- A call row has no slice key: `branch` is the session's (`main`) and `cwd` is the repository root. That is why A5
  joins on `agentId`.
- The code-review plugin left `anthropics/claude-code` in `aef1f311` (2026-10-26). The prompt is now in
  `anthropics/claude-plugins-official/plugins/code-review` (Apache-2.0). Its README describes a 0–100 confidence
  score with a threshold of 80, but `commands/code-review.md` has neither: it uses a validator per finding instead,
  and the command file is the one to follow.
- The frozen diff, thread-transfer S2 (`6ee8dfdf`, parents `7e41a7f7` and `078c229a`), has a historical verdict of
  WARN. Its rows were never recorded, which is the gap spec 15 closes.
- The bundled `/code-review` skill's own text is built in and not on disk, so it was not read.
