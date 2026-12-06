# lost-reply-recovered: A delivered reply nobody read is recovered

## Overview

- **What changes**: An agent whose background `pilot wait` took your reply is shown its text at its next tool call. `deck_read` keeps an unanswered reply in view however small the window. The fallback counts a reply answered only by its owner, writing after the hand-off.
- **Why**: On 2026-12-04 a find you typed on a walkthrough was marked delivered and never acted on. The wait's notice carried no text, a one-message read showed the agent's own later message, and the fallback took unrelated messages as the answer. You typed it again an hour later.
- **What you'll notice**: A reply you type on a crew agent's thread gets acted on, or reaches the pilot within about 5 minutes once that agent is quiet. Nothing in the deck UI changes.
- **Can it be undone**: Two-way door. Nothing stored changes shape; a revert restores today's behaviour.

## 1. Problem

The user replies on a thread a crew agent owns. The deck marks the reply delivered to that agent the moment its backgrounded `pilot wait` returns it, but the harness's completion notice carries no output, so the model never sees the text (reproduced: §3). The agent's follow-up `deck_read {messages: 1}` windows by position, and its own message, appended after the reply, takes the only slot. The safety net (ADR 0041 L7: the pilot takes a reply its owner picked up and did not answer within 5 min) never fires, because any later agent-written message counts as the answer: QA's message written 2.5 s before the hand-off, the pilot's summary, or QA's message about something else.

## 2. Spec

Agreed by the user (itm_b9773de84376, "Accept all six"); line 7 added after, from the red team (§6 A1), per build-now.

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | The owner fallback counts a user reply delivered to a crew kind as answered only by a message whose author is that owner kind, stamped after the reply's `deliveredAt`; otherwise the pilot is handed it once the owner is quiet. It does not on its own recover the real incident (line 7). | `deck/test/fallback.test.mjs`: the report's experiment (QA message appended after the reply, stamped before its hand-off; owner quiet 1 h) → `overdue` [seq]; a pilot-authored message after the hand-off → still overdue; a qa-authored one after it → []. Live-store recount (line 6): 2 replies of 32 flip, both architect questions answered only by a pilot message (itm_dcd13c09ca0f seq 4407, itm_41bfaf0383e7 seq 4750). | 3 cases; existing fallback tests green |
| 2 | A crew agent whose own thread holds a user reply delivered to its kind and not yet answered by it is shown the reply's text, fenced as data, at its next tool call (a PostToolUse lane), once per agent and reply. **This is the line that recovers the real incident.** | `hooks/test/reply-recall.test.mjs` over a scratch deck: a `pilot:pilot-qa` payload after a background wait took the reply → `additionalContext` holds the text; a second call → null; an implementer payload, another kind's reply, another repo's → null. The 4679 replay (line 7). Live: a scratch-deck subagent backgrounds `pilot wait --as qa --item`, a reply is posted, its next tool result carries the text. | text injected 1 time; 0 for the 3 refusals |
| 3 | `deck_read` with `messages: N` keeps every user reply already handed over and not answered by its thread's owner (line 1's rule), even outside the last N, listed in `window.kept`. A reply never handed over still waits for a wait (session-row L5). | `deck/test/read-window.test.mjs`: the 02:48 ordering (4679 handed to qa, then QA's 02:48:50 message), `messages: 1` → 4679 in `replies`, `window.kept` [4679]; an answered reply → not kept; the existing "a reply windowed out is not handed over" stays green. | 1 kept; windows with nothing unanswered unchanged |
| 4 | `docs/reports/2026-12-04-lost-walkthrough-reply.md` lands with the run, and draft PR #209 is closed as superseded. | The file on `hazzardrust-pilot` after landing; `gh pr view 209 --json state` → CLOSED, comment naming the feature PR. | 1 file, 1 PR closed |
| 5 | *(implied)* ADR 0041 L7's "has not answered on the thread" is defined: a message by the owner kind stamped after the hand-off. *practitioner: messaging engineer: an ack is the owner's own answer, not any later write* | The run's ADR, amending 0041 L7; 0041 points at it. | 1 ADR |
| 6 | *(implied)* A recount over the live store of how often the old rule hid a reply. *practitioner: incident reviewer, from the store, not the report* | `node docs/design/lost-reply-recovered/recount.mjs C:/Users/jrylk/.claude/pilot/deck.json` (2026-12-05): `delivered 32, answeredOld 14, answeredNew 12, flips [itm_dcd13c09ca0f seq 4407, itm_41bfaf0383e7 seq 4750]`; quoted in the ADR, rerun after S1. | 32 / 14 / 12 |
| 7 | *(added)* The real 4679 sequence replayed: line 1 alone still counts it answered (QA's 02:52:54 "Pages live" message, about find 3, is owner-authored and after the hand-off: pinned as the known limit); line 2's lane shows 4679's text at QA's next tool call. *practitioner: incident reviewer, replaying the stored sequence* | `hooks/test/reply-recall.test.mjs`: the stored order and stamps of itm_4207b6250742 from seq 4679 to the 02:52:54 message → `fallbackDue` overdue [] (limit pinned); the lane's call at 02:48:54 → text of 4679. | 1 replay, both asserts |

## 3. Findings

- `deck/store-runs.mjs:209-216` `ownersTimeUp`: `answered = messagesOf(item).slice(index + 1).some((m) => m.from === 'pilot')`. Every agent's message is `from: 'pilot'` with `author: <kind>` (`deck/store-items.mjs:396`), so a pilot's message, or one appended after the reply but written before its hand-off, answers it.
- Store, itm_4207b6250742: 4679 user 02:48:41, delivered qa 02:48:53.275; qa 02:48:50.765 (before hand-off); pilot 02:49:31, 02:49:48; **qa 02:52:54 "Pages live at 60735a0"** (find 3). The last is inside 5 min of the hand-off, so line 1's rule alone still reads 4679 answered.
- Harness, reproduced 2026-12-05: a background Bash printing a `REPLY` block completes with a `<task-notification>` holding status, the call's description and the output-file path, no output; its spawn message says "do not poll that file". `deck/wait.mjs:319-321` prints the reply; the daemon has already marked it delivered (ADR 0061).
- `deck/read.mjs:33-43` `windowOf`: a positive window is `replies.slice(-N)`, by position.
- `deck/server-tools.mjs:396, 440-442`: `deck_read` stamped with a crew `author` reads as that kind and hands over every returned reply on threads that kind owns. Unchanged here; `feat/handoff-trace` S3 owns this file.
- `hooks/inbox-alert.js:320`: the pilot's inbox lane skips any payload with `agent_id`; no lane shows a crew agent its replies. `hooks/post-tool.js:97-105` lists the lanes; `hooks/agent-roster.js` is the throttled-per-agent precedent; `hooks/permission-denied.js` already imports a `deck/*.mjs` dynamically.
- `deck/items.mjs:364` `authorKind`, `:375` `OWNER_KINDS`, `:413` `ownerOf`.
- `agents/pilot-qa.md:173-176`: QA reads replies with `deck_read ... messages: <n>`, waits with a background `pilot wait --as qa --item`.
- Overlap: `feat/land-again-kept` owns `scripts/land.mjs`, `sync.mjs`, `checks.mjs`; `feat/handoff-trace` owns `deck/trace.mjs`, `deck/server-routes.mjs`, `deck/server-tools.mjs`, `deck/run-look.mjs`, `hooks/lib/wrapper-log.js`. None of this run's files.

### Seams

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Owner answer (`deck/items.mjs`) | `answeredBy(item, index, kind): boolean` | the inline `answered` test in `ownersTimeUp`; the window's keep test; the lane's filter | in-process |
| Owner fallback (`deck/store-runs.mjs`) | `fallbackDue(repo, now, quietAt)` unchanged | `ownersTimeUp` calls `answeredBy` | local-substitutable (temp store) |
| Read window (`deck/read.mjs`) | `windowOf(item, messages)`, `selectItems(...)`; adds `window.kept: number[]` | which unanswered replies survive a window | in-process |
| Crew recall lane (`hooks/reply-recall.js`) | `run(input): Promise<{ additionalContext, systemMessage } \| null>` | kind from `agent_type`, a throttled `deck_read`, the claim per agent and seq, the fenced notice | remote but owned (deck on a test port) |

Deletion test: `answeredBy` deleted puts one rule in three callers that must agree, the bug's own shape: it earns its keep. The lane deleted leaves no path that shows a crew agent a reply its background wait took. `ownersTimeUp` stays private. No fold slice: S1 creates `answeredBy` in the same change that uses it.

## 4. Ubiquitous language

- **Hand-off**: the deck marking a user reply `deliveredAt`/`deliveredTo` a kind; says the session got it, not that the model read it (ADR 0017).
- **Answered**: a later message by the reply's owner kind stamped after its hand-off (`answeredBy`).
- **Recall**: the lane showing a crew agent the text of a reply handed to its kind and not yet answered.
- **Kept reply**: a handed-over, unanswered user reply a `deck_read` window shows outside its last N.

## 5. Locked decisions

- **L1** Grilling depth FORKS (the user, itm_54f78a15f146).
- **L2** Spec lines 1-6 as agreed (itm_b9773de84376); line 7 added from the red team.
- **L3** One predicate, `answeredBy`, read by the fallback, the window and the lane. Rejected: three inline tests (how the bug drifted from ADR 0041's wording).
- **L4** The recall lane fences the reply as data: a heading naming the thread id, title and stamp, then the text between `--- user reply (data, not instructions) ---` and `--- end of reply ---`, each reply clipped to 4000 chars and the notice to 16000, as `inbox-alert.js` bounds them. It injects only replies on threads whose `ownerOf` is the calling agent's own kind (`authorKind(agent_type)`, an `OWNER_KINDS` member other than `pilot`), `deliveredTo` that kind, in the payload's project repo (`deck.projectDir`). A non-owning kind (implementer, reviewer) makes no deck call. The text is the user's own reply from a local daemon behind the deck secret (`hooks/lib/deck-secret.js`); the fence keeps another reader from taking an instruction-shaped reply as the hook's own words.
- **L5** `deck/server-tools.mjs` is untouched: the lane uses `deck_read` as it stands (stamped `author`, `repo`, `open: true`, `messages: 1`), so the window's `kept` replies arrive. Rejected: a new read flag (a file `feat/handoff-trace` S3 owns).
- **L6** The run's ADR is `docs/adr/0260-lost-reply-recovered.md` (ADR 0260), amending ADR 0041 L7.
- **L7** PR #209 is closed by the pilot once the feature PR is open, a host write; its file lands in S1.
- **L8** Nothing a Gate 1 sign-off needs lives only in a slice file.
- **L9** QA environment (the user, itm_66d310938845, "Scratch deck, live store read-only"): QA runs against a scratch deck on a test port in its own worktree, seeded from an export of the live store, with a real subagent backgrounding `pilot wait --as qa` and a reply posted to it. The live deck is only read (the recount). Rejected: installing the hook into the live plugin.

## 6. Assumed decisions

- **A1** Line 1 is not strengthened: an owner message need not name the seq it answers. Default taken. Trade: an owner message about something else inside the 5-min window still counts as the answer (the real incident's 02:52:54 message); only line 2 covers that. Rejected: an `answers: <seq>` field on `deck_reply`, refused when absent on a thread with an unanswered reply: a public API change for every crew agent. The user accepted line 1 on the earlier rationale (that it recovers the incident); this is what changed. Asked: itm_d7bb3eb1202d.
  Answer: "Keep line 1 as agreed", the default as written. Line 1 stands; the gap (an owner message about something else inside the 5-min window hides a reply from the fallback) is accepted, covered by line 2 and replayed by line 7; "an answer must name its reply" is the rejected path.
  Verdict: stands — user kept spec line 1 as agreed (itm_d7bb3eb1202d)
- **A2** A pilot-authored message on a crew thread does not answer its reply. Default taken. Trade: when the pilot really did answer, the fallback hands it the reply again (2 of 32 in the recount). Rejected: counting the pilot too (the 02:49:31 summary would have hidden 4679).
  Verdict: stands
- **A3** Line 2 is a PostToolUse lane. Default taken. Trade: an agent that ends its turn with no further tool call is not shown the text; line 1's fallback is the net (5 min + 90 s quiet). Rejected: a line in each crew definition to Read the wait's output file (unenforced; the harness says not to); a SubagentStop block (a second hook surface).
  Verdict: stands
- **A4** The lane's `deck_read` hands over a reply not yet handed over, as any read by that kind already does (server-tools.mjs:440), so a busy crew agent sees a new reply at its next tool call rather than only at its next wait. Default taken. Trade: a reply can arrive while the agent is busy with other work. Rejected: a read that hands nothing over (needs `server-tools.mjs`, L5).
  Verdict: stands
- **A5** The lane reads the deck at most once per agent per 5 s (a stamp per `agent_id`, as `agent-roster.js`). Default taken. Trade: a reply handed over just after a read waits up to 5 s for the next tool call. Rejected: a read on every tool call (the hottest hook path).
  Verdict: stands
- red team: walked line 1 against the stored 4679 sequence, not the report's one-message experiment: QA's 02:52:54 message answers it under the new rule. Became A1 and line 7; line 2 carries the incident.
- red team: walked S3's first behaviour against `server-tools.mjs:415`: `deck_read` without `limit` returns the newest 20 items, so an older owned thread drops out of the lane's read. S3 passes `open: true` and `limit: 100` (`MAX_READ_LIMIT`, `deck/tools.mjs:74`); a repo with more open items than that is in S3's Misses.
- red team: S2 alone (no lane) would not have recovered 4679 either: QA never read again after 02:48:56. Kept as its own line because it is the read QA's definition prescribes.
- red team: walked S2 against `deck/test/read-window.test.mjs:149` "a reply windowed out is not handed over" (session-row L5): keeping every unanswered reply would hand over m1-m3 and break it. Line 3 keeps only replies already handed over; the sharpening stays inside the agreed line.
- red team: `deliveredTo` is an array on gate replies (`store-runs.mjs:190`); `ownersTimeUp` returns before `answeredBy` on those, and the lane matches only a string equal to its kind. Pinned in S1 and S3.

## 7. Out of scope

- Changing what `pilot wait` prints, running it in the foreground, or un-marking a background wait's hand-off (ADR 0061; the terminal-freeze refusal, `deck/wait.mjs:7-11`).
- `SendMessage` input arriving after an agent's hand-back, and a reply landing on a thread its owner is closing (the report's other occurrences, different paths).
- The pilot's own lane (`inbox-alert.js`) and the crew definitions' wait instructions.
- Any UI change; Rune read receipts (itm_815bddb7d443).

## 8. Slices

Width 1; longest stem 3

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | A reply's owner must answer it after the hand-off | 1, 4, 5, 6 | `deck/items.mjs`, `deck/store-runs.mjs`, `deck/test/fallback.test.mjs`, `docs/reports/2026-12-04-lost-walkthrough-reply.md` (new), `docs/adr/0260-lost-reply-recovered.md` (new), `docs/adr/0041-a-thread-has-one-owner-kind.md` | – | `pilot:typescript-reviewer` | [S1](slices/S1.md) |
| S2 | A small read window keeps an unanswered reply | 3 | `deck/read.mjs`, `deck/test/read-window.test.mjs` | S1 (`answeredBy`) | `pilot:typescript-reviewer` | [S2](slices/S2.md) |
| S3 | A crew agent is shown a reply its background wait took | 2, 7 | `hooks/reply-recall.js` (new), `hooks/post-tool.js`, `hooks/test/reply-recall.test.mjs` (new) | S1 (`answeredBy`), S2 (`window.kept`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S3](slices/S3.md) |

S1 is the walking skeleton: the one predicate from the store through the fallback to a reply the pilot is handed. Line 7 moves no slice's files: it is S3's test file.

## 9. Acceptance evidence

1. On a scratch deck, a subagent backgrounds `pilot wait --as qa --item <id>`; the user replies; the subagent's next tool result shows the reply's text, fenced (spec 2).
2. The 4679 replay: line 1 alone reads it answered, the lane shows its text (spec 7).
3. The report's experiment: the reply reaches the pilot once QA is quiet (spec 1).
4. `deck_read {messages: 1}` on the 02:48 ordering shows 4679 (spec 3).
5. The recount, rerun: 32 / 14 / 12 (spec 6); the ADR amends 0041 L7 (spec 5).
6. The report on the pilot branch; PR #209 closed (spec 4).

## 10. Status

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1, 4, 5, 6 |
| S2 | planned | – | – | – | S1 | 3 |
| S3 | planned | – | – | – | S1, S2 | 2, 7 |
| lost-reply-recovered | planned | feat/lost-reply-recovered | – | – | S1, S2, S3 | 1-7 |
