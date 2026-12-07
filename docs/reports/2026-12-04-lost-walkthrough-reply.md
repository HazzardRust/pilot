# A user reply on a QA walkthrough was marked delivered and never acted on

Date: 2026-12-04. Deck 0.9.14 (same code on `main` at 35f508f7). Problem analysis, cause only; no fix designed.

## What happened (UTC)

Thread: a QA-owned `walkthrough` in a consumer repository, owner `qa` throughout.

| Time | Event | Stored fields |
| --- | --- | --- |
| 02:43:57.787 | User find 1 (rename a section, colours) | seq 4678, deliveredAt 02:43:58.199, deliveredTo `qa` |
| 02:44:12.930 | QA: "Heard: ..." | from `pilot`, author `qa` |
| 02:48:41.018 | **User find 2** (re-lay the file-drop card, "rename it to file") | seq 4679 |
| 02:48:50.638 | QA calls `deck_reply` "Built, live now ... (tip abe3578)", about find 1 | stored repliedAt 02:48:50.765, appended **after** seq 4679 |
| 02:48:51.294 | QA runs `pilot wait --as qa --item <thread>` with `run_in_background: true` | |
| 02:48:53.275 | That wait returns seq 4679 | 4679 deliveredAt 02:48:53.275, deliveredTo `qa` |
| 02:48:53.601 | QA gets the harness task-notification: summary only, no reply text | |
| 02:48:54.531 | QA `TaskStop` on the wait: "not running (status: completed)" | |
| 02:48:56.910 | QA `deck_read {messages: 1}`: the window shows QA's own 02:48:50 message (shown 1 of 5); 4679 is outside it | |
| 02:49:16.206 | QA hands back at its context advisory; the hand-back does not mention find 2 | |
| 02:49:31 | Pilot posts a round-two summary on the thread | from `pilot`, author `pilot` |
| 02:49:39 | User find 3: deliveredTo `pilot`, acted on | seq 4680 |
| 03:58 | User repeats find 2: "this never got acted on" | |

The wait's output file holds the reply text (grep count 1); the QA agent never read it. The reply text appears in no
transcript of that session (neither the QA agent's nor the pilot's) before the user repeated it at 03:58.

## Causes

| # | Cause | Status | Evidence |
| --- | --- | --- | --- |
| C1 | The owner fallback (L7) treats any message from an agent that sits after the reply in the thread as its answer, including one written *before* the reply was handed over. Here QA's 02:48:50 message (2.5 s before the hand-off) and the pilot's 02:49:31 summary both count, so the reply's time-up is `null` and it is never handed to the pilot. | **Confirmed by experiment** | `deck/store-runs.mjs:209-216` `ownersTimeUp`: `const answered = messagesOf(item).slice(index + 1).some((message) => message.from === 'pilot'); return answered ? null : ...`. Experiment below. |
| C2 | The hand-off was recorded on a path whose text the model never saw: a backgrounded `pilot wait` marks `deliveredAt` when it returns, but the text goes to a task output file, and the notification carries no text. The agent's follow-up `deck_read {messages: 1}` windows by array position, and QA's own later-appended message took the last slot. | Observed in the QA transcript; not reproduced | QA transcript, entries at 02:48:51 to 02:48:57 (table above); ADR 0017 already states "the pilot has it means the reply reached the session, not that the model read it". |
| C3 | The pilot received the reply and dropped it. | Rejected | deliveredTo is `qa` only; the reply text is absent from the pilot's transcript. |

C2 is why QA did not act; C1 is why nothing recovered it. Either alone is survivable: without C1 the L7 fallback
would have handed the reply to the pilot 5 min after the hand-off, once QA had gone quiet.

### Experiment (C1)

A throwaway test on a temp store (`tempDeck`), not committed: post a QA walkthrough, `addReply` a user reply,
optionally `addPilotMessage(..., 'qa')` after it, then `markDelivered([reply], 'qa')`, then
`fallbackDue(repo, now + 1h, () => 0)` (owner quiet).

| QA message after the reply | deliveredTo | `overdue` | `nextAt` |
| --- | --- | --- | --- |
| no (revert) | `qa` | `[1]` | `null` |
| yes (cause present) | `qa` | `[]` | `null` |

One difference flips the outcome: with the earlier-stamped QA message present, the reply is never overdue, at any time.

## The other occurrences this session

| Occurrence | Same cause? |
| --- | --- |
| Replies at 03:17, 03:56, 03:58 handed to the pilot with `unheard by qa` | No. These are the never-picked-up path (`deck/server-wait.mjs:771-779`, L9): no `deliveredAt`, so C1's branch does not apply. They show the recovery working where a reply was never handed over. |
| Three `SendMessage` calls from the pilot to a running QA agent, "queued for delivery ... at its next tool round", that arrived only after QA's hand-back | No, a harness behaviour, not the deck. Same shape as C2, though: input in flight while an agent ends its turn. Not tested. |
| Earlier friction row: a typed follow-up ("use edit") 10 s after a button press; the thread was resolved on the press and could not be re-resolved | Not tested. A reply landing on a thread its owner is closing; related shape, likely a different code path (resolution, not the fallback). |

## Where a fix would go

- C1: `ownersTimeUp` in `deck/store-runs.mjs`, the `answered` test: count only an owner-authored message stamped after the reply's `deliveredAt`.
- C2: where a wait is handed over without the model seeing it (`pilot wait` run in the background, `deck_read`'s windowing by position). Not designed here.
