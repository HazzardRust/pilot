---
status: accepted
date: 2026-12-07
tags: [threads, crew, deck]
supersedes: []
superseded_by: []
paths: [docs/design/thread-transfer/architecture.md, deck/items-pass.mjs, deck/items.mjs, deck/store-items.mjs, deck/tools.mjs]
---
# A thread's owner can transfer it to another agent

This amends ADR 0053 ("passes stay between the pilot and QA") and ADR 0058 (`PASS_KINDS` unchanged for the auditor). A thread could pass only to the pilot or QA, so a question the pilot wanted the opportunity analyst to answer stayed the pilot's: every reply on it went through the pilot, which relayed it by hand (thread-transfer §1). The user asked that any owner of a thread can hand it to another agent, which answers it there.

We decided:

- **Who passes is unchanged (L1).** The owner, or the pilot on any thread it does not already own to the receiver; a receiver, being the owner, may pass on. Ownership stays by kind, not agent instance (L2), and `author` stays hook-stamped (L3).
- **Receivers are every owner kind but the teacher (A1).** `PASS_KINDS = ['pilot', 'qa', 'architect', 'auditor', 'problem-analyst', 'opportunity-analyst']`, the `to` enum of `deck_reply`. The teacher still owns only the lessons it posts, so a decision never drifts onto a thread the pilot does not close (ADR 0053).
- **Beyond pilot and QA only a question or a report passes (A2).** `PASS_THREAD_KINDS = ['question', 'report']`; a gate2, walkthrough, signoff, handoff, crew-handoff or lesson keeps today's rule, since a receiver that owns a thread can resolve it.
- **One copy of the rule (L4).** `passRefusal(item, writer, to)` in `deck/items-pass.mjs` returns null or the refusal's text, and `addPilotMessage` throws that text; `passesTo(to, kind)` is its receiver and thread-kind half. `PASS_KINDS` stays declared in `items.mjs`.
- **The fallback note follows the rule.** A thread that fell back to the pilot offers the pass back to its owner kind only where `passesTo` takes it: an architect's question offers `to: "architect"`, an auditor's `audit` item offers none.

Rejected:
- Analysts only as receivers: the architect and auditor are owner kinds with waits of their own, and a second list would drift from `OWNER_KINDS`.
- Any thread kind beyond pilot and QA: a receiver could then resolve a gate or walkthrough the user has not signed.
- Per-agent owners: no stamp exists for an agent instance.

**Consequences**:
- An architect or auditor can be handed a user question mid-run; the passer tells the receiver the id, since a pass with no carried reply wakes nobody (L5).
- A pass's refusal names the owner, as any write by a non-owner does.
- The pilot can pass the architect's merge question to another kind, whose resolve then reads as the merge decision (`mergeDecisionOf` keys on the author). QA could already be handed one; only the pilot starts it, so it is accepted, not refused.
- Recorded in `docs/design/thread-transfer/architecture.md` (§5 L1-L4, L7; §6 A1, A2); deck threads itm_ac17fc2f30d0, itm_fe4be1958d62.
