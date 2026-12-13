---
status: proposed
date: 2026-12-13
tags: [agents, prompt-cache, waits, cost, long-wait-cache]
supersedes: []
superseded_by: []
paths: [agents/pilot-qa.md, agents/pilot-architect.md, agents/pilot-co-pilot.md, scripts/test/long-wait-cache.test.mjs, docs/design/long-wait-cache/architecture.md]
---
# The long waiters ask for the 1-hour prompt cache in their own files

A crew subagent gets Claude Code's 5-minute prompt cache even on a subscription, while the main session gets an hour.
QA, the architect and the co-pilot park on waits of up to 55 minutes (`deck/tools.mjs` `MAX_WAIT_MS`), so each wake
re-writes their whole context. Over the Nov-Dec call log a 1-hour cache would have cut the co-pilot's spend about 11%,
QA's 7% and the architect's 2%, and would have cost implementers 4% and reviewers 30-35% more, since a 1-hour write
is priced 2x input against 1.25x. We decided to ask for the hour only where it saves, in the agent's own frontmatter.

## Decision

- **L1** The lifetime is set per agent in its own file, block form, after `model:`:
  `experimental:` with `cacheTtl: 1h` indented under it. Rejected: Claude Code's subagent cache-lifetime setting and its
  environment variable (named in the architecture, §5 L1), which put every subagent on the hour and write a user
  setting.
- **L2** QA and the architect get the hour; implementers stay on 5 minutes.
- **L3** The co-pilot gets the hour: the largest saving, about 11% over 185 runs. Rejected: shorter waits so it never
  passes 5 minutes, which multiplies wake calls about 11x and belongs to the wait lengths, not the cache.
- **L4** The context guard stays size-based. No hook, setting, environment variable or install change ships.
- `scripts/test/long-wait-cache.test.mjs` pins the key to exactly these three `agents/*.md` and keeps it out of every
  other agent and out of every body.

## Assumed

- **A1** The auditor stays on 5 minutes: 3 logged runs are no evidence. Trades: if its -26% is real, a rare agent
  overpays by a few dollars a month.
- **A2** The problem analyst, opportunity analyst, lander, fundamentalist and teacher stay on 5 minutes; their sums run
  +6% to +14%, and the teacher has no data.

## Consequences

- Claude Code reads `experimental.cacheTtl` from subagent files from v2.1.248; it ranks below the setting and the
  variable, and `1h` is ignored while the subscription draws usage credits.
- A plugin agent loads from the installed plugin copy, so the real three files are proven only after release, by the
  1-hour writes the call log shows for them (`docs/design/long-wait-cache/ttl-sum.mjs`). Before landing, a scratch
  plugin probe showed the key takes on a plugin subagent: 1-hour write on the first call, a 100% cache read after a
  330 s wait.
- Removing the hour is three lines per file.

## Revisit when

- The call log after release shows no 1-hour writes for qa, architect or co-pilot: the key is not honoured on the
  installed plugin.
- A plan-usage rate for 1-hour writes is published that weighs them harder than 2x input: the architect's -2% may flip.
- An agent parked on the hour is seen compacted mid-run.
