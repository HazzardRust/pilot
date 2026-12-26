# Small jobs skip the queue and the full crew

Built with progress recording, on the same branch, after its three parts.

The user's words, 26 December: "honestly its taking forever for us to build stuff". They agreed that small
jobs skip the full crew and the build lane.

Measured this week: a fix of about 70 lines took 22 minutes and about 215,000 tokens to plan, was signed, and
still could not start, because one ticket builds at a time. "Build in layers" waited about 42 hours between
its signed plan and its first commit.

## What it does

1. A small job starts at once, whatever else is building. It never waits for the build lane and never holds it.
2. It gets one builder, one separate reviewer, and the user's sign-off. No architect, co-pilot, whole-feature
   review or separate QA.
3. The user tries it, or sees its proof, before signing. Nothing lands without that press.
4. The deck shows which jobs are small and what each is doing, from the facts progress recording collects.
5. A job that outgrows "small" says so and asks, instead of growing quietly.
6. Work touching sign-in, permissions, secrets or data that cannot be recovered is never small.

## For the user to decide in the session

- What counts as small. Suggested start: up to 300 changed lines.
- How many small jobs may run at once, inside the limit on live agents.

## Known traps

- "Small breaks fix themselves" removed an earlier short route on purpose. Read why in `docs/design/self-right/`
  before adding this one.
- `agents/pilot-implementer.md` and `agents/pilot-co-pilot.md` are being rewritten in another session. Leave
  both alone and list any line there that should change.
