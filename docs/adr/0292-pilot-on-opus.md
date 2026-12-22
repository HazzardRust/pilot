---
status: proposed
date: 2026-12-22
tags: [pilot, models, cost]
supersedes: []
superseded_by: []
paths: [agents/pilot.md, hooks/lib/model-windows.js, deck/prices.json]
---
# The pilot runs on Opus

We decided that the pilot's own session runs on Opus 5.6 instead of Fable, through the `opus` alias its Opus crew already uses. This amends ADR 0150, whose Models table gave the pilot Fable; the other roles are unchanged.

## Context

The user asked for the pilot's model to be replaced with Opus 5.6. On 2026-12-22, `claude --model opus` on Claude Code 2.1.355 reported `claude-opus-5-6` with a 1M window. Opus 5.6 lists at $4 / $20 per MTok; Fable 5.1 lists at $10 / $50.

## Decision

- `agents/pilot.md` declares `model: opus`, and the Models table says Opus for the pilot.
- The window table and the deck's prices know `claude-opus-5-6`, so the context marks and the analytics cost read it.

## Rejected

- *Pinning `claude-opus-5-6`*: every other agent declares an alias, and a pin would leave the pilot behind its own crew at the next Opus release.

**Consequences**: the pilot's tokens cost 40% of Fable 5.1's list rate. The pilot moves with the `opus` alias, so a later Opus reaches it without a change here. No run has yet compared the pilot's judgement on the two models.
