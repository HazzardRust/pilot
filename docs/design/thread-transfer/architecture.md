# thread-transfer: A thread's owner can transfer it to another agent

## Overview

- **What changes**: A thread's owner, or the pilot, can hand a question or report thread to another agent, not only to the pilot or the tester. That agent answers you there itself. If it goes quiet, the thread comes back to the pilot as today.
- **Why**: On 2026-12-05 an agent's answer on your question was refused ("owned by pilot") and the pilot had to post it for it.
- **What you'll notice**: The agent you are talking to answers on the thread, and the header shows it as owner. Your reply after a hand-over goes to that agent; one it never picks up reaches the pilot about 30 s after it goes quiet.
- **Can it be undone**: Two-way door. Nothing stored changes shape (`owner` is already a stored field); a revert narrows the pass list again and a passed thread reads as its stored owner's.

## 1. Problem

Only a thread's owner writes on it (ADR 0041). A thread can be passed only to `pilot` or `qa` (`PASS_KINDS`). When the pilot wants another agent, such as the opportunity analyst, to answer the user directly, the deck refuses that agent and the pilot relays. The user wants an owner to hand a thread to another agent, and the existing dead-owner fallback to the pilot to keep working for a passed thread.

## 2. Spec

Draft lines 1-5 from the ticket; 6 and 7 added from the research (main, build-now); 8 and 9 from depth and A2.

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | The pilot, or a thread's owner, passes a question to another agent kind with `deck_reply` `to`; that kind's `deck_reply` there is then accepted. A non-owner's pass is refused. | `deck/test/transfer.test.mjs`: pilot passes a question to `opportunity-analyst`, analyst reply 200; architect (not owner) passing it → refused naming the owner. | 3 cases |
| 2 | After a pass, a user reply on that thread is handed to the new owner kind, not the old one. | same file: user reply after the pass → the analyst's wait gets it, the pilot's wait does not. | 1 kind woken |
| 3 | A passed thread whose new owner goes quiet with an unanswered user reply falls back to the pilot, as for a thread that kind posted. | `deck/test/transfer-fallback.test.mjs`: analyst-owned by pass, reply unclaimed, analyst quiet → `fallbackDue` overdue [seq]; `deck/test/fallback.test.mjs` green unchanged. | 1 case; existing 20 tests green |
| 4 | The incident replayed: the pilot passes a question it owns to the opportunity analyst, and the analyst's answer lands there itself. *practitioner: incident reviewer, from itm_2662f6d8428f's stored sequence* | Live on a scratch deck (temp `PILOT_DECK_DIR`, own port): the refusal text "is owned by pilot; send your point to pilot" absent after the pass; the analyst's message on the thread. | 0 refusals |
| 5 | The pilot's and receiving crew definitions say who may pass, to whom, and that a receiver told a thread id waits on it with `pilot wait --as <kind> --item <id>`. | The definitions' diff; `scripts/test/pilot-agents.test.mjs` green. | 5 definitions |
| 6 | *(added)* A user reply carried by a pass gets its 30 s pick-up time from the pass, not from when it was typed, so it is not bounced to the pilot the instant it moves. | `transfer-fallback.test.mjs`: reply typed at t, passed at t+10 min, receiver unheard → not overdue at pass+29 s, overdue at pass+30 s. | 2 asserts |
| 7 | *(added)* A reply that fell back from an architect, auditor or analyst thread tells the pilot it may pass it back to that kind; a teacher's still reads "cannot be passed back". | `deck/test/architect-owner.test.mjs`, `auditor-owner.test.mjs`: fallback note names `to: "architect"` / `to: "auditor"`; lesson case keeps the refusal text. | 3 notes |
| 8 | *(depth)* The thread shows who holds it after a pass: the pass message by its writer, and the header's owner label is the new kind, live. *practitioner: help-desk lead: reassignment is visible on the ticket* | `deck/test/pass.test.mjs` "the owner label is in a live region" stays green; looked at in line 4's replay. | 1 label |
| 9 | *(A2)* A gate2, walkthrough, sign-off, hand-off or lesson cannot be passed beyond pilot and QA; gate1, ticket, chat and user threads stay the pilot's. | `transfer.test.mjs`: each of the 5 kinds passed to `opportunity-analyst` → refused; walkthrough to `pilot` still 200 (`pass.test.mjs`). | 5 refusals |

## 3. Findings

- `deck/items.mjs:375-378`: `OWNER_KINDS` (7 kinds) and `PASS_KINDS = ['pilot','qa']`. `:413` `ownerOf` pins chat, user, ticket and gate1 to the pilot. File at 798 of 800 lines.
- `deck/store-items.mjs:378-412` `addPilotMessage`: refuses a `to` outside `PASS_KINDS` (`:382`), refuses a pass on chat/user (`:387`), sets `item.owner = to` and re-sequences in-flight user replies (`:401-409`), `carries` on the pass message. `:543` `mayWrite`: the owner may pass; the pilot may pass any thread to a kind other than its owner; helpers reply only on pilot threads. `:564` the owner may resolve. File at 799 lines.
- `deck/tools.mjs:237`: `deck_reply.to` is `{ enum: PASS_KINDS }`, so the schema follows the constant.
- `deck/store-runs.mjs:126-138`: a user reply is handed to `ownerOf(item)` unless already handed to another kind (A9). `:210` `ownersTimeUp` starts the pick-up clock at `reply.repliedAt`; `:225` `waitingOnForeign` reads the stored owner, so a passed thread falls back with no change. 790 lines.
- `deck/items-answer.mjs`: `answeredBy`, where lost-reply-recovered landed (ADR 0260), not `deck/items.mjs`.
- `deck/server-wait.mjs:755` `fellBackNote` offers a pass back only to a `PASS_KINDS` owner: the source of "a thread cannot be passed back to architect". `:771-779`: a reply never picked up with no wait parked on its item makes its owner quiet now (never-stuck spec 24), which with a typed-at clock bounces a carried reply at once (spec 6).
- `hooks/deck-author.js`: `author` is stamped from the harness `agent_type`; an agent's own value never survives. `deck/wait.mjs:345`: `--as` is a claimed kind, crew waits need `--item`.
- ADRs 0041 (one owner kind), 0053 and 0058 (passes stay pilot and QA), 0260 (answeredBy). Pinning tests: `owner.test.mjs:198`, `architect-relay.test.mjs:34`, `architect-owner.test.mjs:111`, `auditor-owner.test.mjs:123`.

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Pass rule (`deck/items-pass.mjs`, new) | `passRefusal(item, writer, to): string \| null`; `passedAt(item, index): string \| undefined` | the `PASS_KINDS` check (`store-items.mjs:382`), the chat/user check (`:387`), `mayWrite`'s `to` branch (`:546`), the new thread-kind rule; the carried reply's pass time for `ownersTimeUp` | in-process |
| Owner fallback (`deck/store-runs.mjs`) | `fallbackDue(repo, now, quietAt)` unchanged | `ownersTimeUp` reads `passedAt` | local-substitutable (temp store) |

Deletion test: the pass rule today lives in three places in a file at its line bar; deleting `passRefusal` would put the new thread-kind rule in a fourth. It earns its keep. `fellBackNote` survives unchanged: it reads `PASS_KINDS`. No fold slice: S1 creates `passRefusal` in the change that uses it (lost-reply-recovered's precedent).

## 4. Ubiquitous language

- **pass**: a `deck_reply` with `to`, moving a thread's owner kind in one write. Called "transfer" by the user; the code says pass.
- **receiver**: a kind in `PASS_KINDS`.
- **carried reply**: a user reply not yet handed to anyone, moved with a pass.
- **fall back**: the deck making a quiet owner's thread the pilot's.

## 5. Locked decisions

Depth: forks (itm_684454906d8c). Only A1 and A2 fork and are posted; the rest stand here.

| L | Decision | Rationale | Rejected |
| --- | --- | --- | --- |
| L1 | Who passes is unchanged: the owner, or the pilot on any thread; a receiver, being the owner, may pass on. | `mayWrite` already says so; the user's "any owner of a thread". | Receiver may pass back to pilot only: a second rule for one kind. |
| L2 | Ownership stays by kind, not by agent instance. | ADR 0041; one analyst per deck, one architect per run. | Per-agent ids: no stamp exists for them. |
| L3 | No new trust input: `author` stays hook-stamped; `pilot wait --as` stays a claimed read. | The pass widens who writes, not who can claim a kind. | Signing waits: out of this ticket. |
| L4 | The pass rule lives in `deck/items-pass.mjs`; `PASS_KINDS` stays declared in `items.mjs` (one line edited). | `items.mjs` and `store-items.mjs` sit at the 800 bar; no import cycle. | Moving `PASS_KINDS` out: churns every importer and `facades.test.mjs`. |
| L5 | A pass with no carried reply wakes nobody; the passer tells the receiver the id (SendMessage), and the receiver waits on it. | Today's pass semantics; a wake for an agent not waiting is lost anyway, and the fallback covers it. | A deck wake on every pass. |
| L6 | The pick-up clock of a carried reply starts at the pass (spec 6). | Otherwise every pass of an in-flight reply bounces to the pilot under the unheard rule. | Leaving it: the feature fails its own case. |
| L7 | The run's ADR, `docs/adr/NNNN-thread-transfer.md`, amends 0053 and 0058's "passes stay between the pilot and QA"; those two point at it. | The rule they record moves. | Editing them in place. |

## 6. Assumed decisions

- **A1** Receivers: `PASS_KINDS` = every `OWNER_KINDS` but `teacher` (pilot, qa, architect, auditor, problem-analyst, opportunity-analyst). Trades: an architect or auditor can be handed a user question mid-run. Rejected: analysts only. Posted itm_ac17fc2f30d0.
  Verdict: stands — assumed: all owner kinds but teacher, itm_ac17fc2f30d0 open
- **A2** Thread kinds: beyond pilot and QA, only `question` and `report` threads pass; gate2, walkthrough, signoff, handoff, crew-handoff, lesson keep today's rule. This narrows "any owner of a thread". Trades: no agent holds a walkthrough conversation. Rejected: any thread, since the owner can resolve its thread (`store-items.mjs:564`). Posted itm_fe4be1958d62.
  Verdict: stands — assumed: question/report threads only, itm_fe4be1958d62 open
- **A3** Base: cut from `origin/hazzardrust-pilot` (60573486), not `pilot base`'s `feat/handoff-trace` (cdd453aa, CI red): the ticket stands on lost-reply-recovered, merged there, and handoff-trace is 22 ahead / 142 behind. Trades: handoff-trace's change is not under this run. Main's call; not posted.
  Verdict: stands — lost-reply-recovered, which this stands on, is merged on hazzardrust-pilot at 60573486 and absent from feat/handoff-trace, parked red
- red team: a carried reply keeps `repliedAt`, so under the unheard rule it falls back the moment it moves (`store-runs.mjs:213`, `server-wait.mjs:776`). Became spec 6, L6, S2.
- red team: widening `PASS_KINDS` flips four pins and `fellBackNote`'s text in the same change; S1 owns all four test files so none half-builds it (spec 7 in S1, not S2).
- red team: `items.mjs` 798, `store-items.mjs` 799 lines: S1 must net ≤ +1 in `store-items.mjs` (the three folded checks free 5 lines). S2's `store-runs.mjs` at 790 has room.
- red team: S3 edits `agents/pilot.md`, which the start-prompt ticket itm_dc8b67e26cd8 moves; S3 runs last and re-reads `pilot.md` from the integration branch.

## 7. Out of scope

A deck wake for a pass with nothing carried; per-agent ownership; signing `pilot wait --as`; passing gate1, ticket, chat or user threads; any UI change beyond what the owner label already does.

## 8. Slices

Width 1; longest stem 3 (S3 after S2 is main's drift order for `agents/pilot.md` and the replay that needs S2).

| S | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | A question passes to the opportunity analyst, which answers there | 1, 2, 7, 9 | `deck/items-pass.mjs` (new), `deck/items.mjs`, `deck/store-items.mjs`, `deck/tools.mjs`, `deck/README.md`, `deck/test/transfer.test.mjs` (new), `deck/test/owner.test.mjs`, `deck/test/architect-relay.test.mjs`, `deck/test/architect-owner.test.mjs`, `deck/test/auditor-owner.test.mjs`, `docs/adr/NNNN-thread-transfer.md` (new), `docs/adr/0053-…`, `docs/adr/0058-…` | – | typescript, security | [S1](slices/S1.md) |
| S2 | A passed thread whose new owner is quiet comes back to the pilot | 3, 6 | `deck/items-pass.mjs`, `deck/store-runs.mjs`, `deck/test/transfer-fallback.test.mjs` (new) | S1 (`deck/items-pass.mjs`) | typescript | [S2](slices/S2.md) |
| S3 | Crew definitions say who passes, and the incident replays clean | 4, 5, 8 | `agents/pilot.md`, `agents/pilot-opportunity-analyst.md`, `agents/pilot-problem-analyst.md`, `agents/pilot-architect.md`, `agents/pilot-auditor.md` | S1 (`PASS_KINDS`), S2 (carried-reply clock the replay exercises) | security | [S3](slices/S3.md) |

## 9. Acceptance evidence

On a scratch deck: the pilot passes a question to the opportunity analyst; the header shows the analyst; the analyst's reply lands with no refusal (4, 8, 1). A user reply goes to the analyst only (2). The analyst stops; within about 30 s plus its quiet window the thread is the pilot's, with a note offering to pass it back (3, 6, 7). A pass of a walkthrough to the analyst is refused (9). The definitions' diff (5).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | slice/thread-transfer-s1 | – | pilot-thread-transfer-s1 | – | 1, 2, 7, 9 |
| S2 | planned | slice/thread-transfer-s2 | – | pilot-thread-transfer-s2 | S1 | 3, 6 |
| S3 | planned | slice/thread-transfer-s3 | – | pilot-thread-transfer-s3 | S2 | 4, 5, 8 |
| feature | planned | feat/thread-transfer | – | pilot-feat-thread-transfer | S3 | 1-9 |
