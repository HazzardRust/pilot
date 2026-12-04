---
status: accepted
date: 2026-12-04
tags: [tests, prompt-pins, merge]
supersedes: []
superseded_by: []
paths: [docs/design/pin-history/architecture.md, scripts/test/measure-prompt.test.mjs, scripts/test/qa-preview.test.mjs, scripts/test/pin-history.test.mjs]
---
# Prompt pins carry one number; their dated history is frozen here

Every feature that grew a prompt appended a dated line above a pin in `scripts/test/measure-prompt.test.mjs`, `scripts/test/qa-preview.test.mjs` and the two `deck_read` schema pins, and three wording tests parsed those lines, so each raise forced one more. Two features in flight conflicted at the same spot on every base merge, as four runs reported (audit F2). We decided that each pin is one number with one comment citing this ADR; that the existing history moves once, verbatim, into the section below and stays frozen (L2); that the three history-parsing tests are deleted, the other tests of their files kept (L3); that the pins stay one test per agent, not a table, so raising two pins edits lines far apart (L4); that the `deck_read` schema pin comments go too (L5); and that the guard is a test, `scripts/test/pin-history.test.mjs`, whose failure says where a reason goes, so the prompt pays nothing (L6). A raise's reason goes in its commit message and is read with `git log -L '/own <= /,+1:<file>'` (A1); pins stay the exact measured number, so two raises of the same pin conflict on one line, settled by re-measuring (A2). Rejected: deleting the history outright (four runs' reasoning lost); retargeting the three tests at this ADR (they would test text nobody edits); one `PINS` table (adjacent lines conflict); an append-only log here (two features append at one end of file and conflict); headroom budgets rounded up (growth under the headroom goes unseen).

**Consequences**: two features raising different pins merge clean; the same pin conflicts on one line. A later raiser who skips the reason in its commit message leaves the number unexplained; its reviewer reads the commit.

## Pin history (frozen)

Moved verbatim from the test files at the slice that wrote this ADR; nobody appends.

### pilot

```text
L8 (reset 2026-09-25): the pilot's and the explorer's own prompt share, measured
against the real repository rather than the fixture above, stay under their budgets.
QA's own-share budget (<= 4357.25) is tested in scripts/test/qa-preview.test.mjs; this
reuses that test's pattern for the other two agents whose budgets L8 reset.
ticket-states S16 lowered the pilot's from 10342: full auto's prose went, net of the modes'.
merge-first S2 lowered it from 10336.75: the merge sentence moved into the architect.
merge-first S5 lowered it from 10271.5: the gate prose reworded to name the Sign off press.
pilot-branch S5 lowered it from 10270.75: land and the merge order, paid for by the stack lines removed.
pilot-branch S12 lowered it from 10266.25: "Sub-deck" replaced "Modes" and step 4's agent count.
pilot-branch FA lowered it from 10265: Needed folded into the sub-deck's ending paid for branch protection.
pilot-branch QA (A23) lowered it from 10260: the role is read with `pilot budget`, not `GET /api/record`.
pilot-branch QA (F) lowered it from 10258.75: integrate names `pilot --dir <worktree>`, not "in that worktree".
yellow-agent S1 lowered it from 10258.25: "Yellow" replaced "Sub-deck"; its run moved to pilot-co-pilot.md.
yellow-agent S4 lowered it from 10132.5: the Sign off names no park, a signed ticket being already not live.
yellow-agent S5 lowered it from 10128: "Mark yours" scopes the blocking test, paid by "between the two".
yellow-agent fix round lowered it from 10124.5: the co-pilot's `yellow` budget, paid by "run here" and "a ticket with".
clear-waits-co-pilot S2 lowered it from 10124: the co-pilot and release clause and enum, paid by the stale gate1 sentence and a list-is-a-form tail.
user-thread-listener S1 lowered it from 10115.5: the read-the-output sentence, paid for by the "already failed to wait" clause.
co-pilot-reports S3 lowered it from 10115: one reply per override and the PR-title formats, paid for by T1 to T3 and two more reason clauses.
co-pilot-reports fix lowered it from 10109: QA-F1 deleted " to `main`" from step 8.
walkthrough-taste S3 lowered it from 10107: step 8 reads as a look for taste at what QA left running, its list cut to five bare nouns and the machine checks "in a table".
security-reviewer S4 lowered it from 10098: step 5's security hold and step 7's consider row, paid by step 7's subtraction list and coverage line, both the fundamentalist's own.
security-reviewer fix round lowered it from 10096: step 5 holds on the Reviewers line and a `Verdict:` line in the PR body, the trigger hit being the implementer's and the fundamentalist's.
slice-graph S3 lowered it from 10098: deck_status's after became a list by S<n>, paid for by dropping delivers (A2).
slice-graph S4 lowered it from 10064: step 4 reads parallelism off the lanes, paid for by dropping the `delivers` mirror (A2).
security-reviewer's merge of base pilot lowered it to 10044.25: both features' cuts to agents/pilot.md, measured together.
gate2-lands S3 left it at 10044.25: step 9 reads the deck's landing with `pilot landing`, paid for by its own run-land clauses (10037 to 10040).
co-pilot-successor S1 raised it from 10044.25 by the Yellow clause's measured cost (L6): a paused co-pilot's successor, spawned with three ids.
co-pilot-successor fix raised it from 10081.75: QA-Q3 resolves the crew-handoff after the spawn, part paid by QA-Q4's "own hard".
red-lands-on-pilot S1 left it at 10088: step 7 runs `pilot land` and step 9 sends a refusal to QA, paid by the narrowed merge-conflict row (10086.5 to 10085.5).
research-first S1 raised it from 10088 to the measured 10123 (L5): the research-first clause in §3 cost 36.5 (10086.5 to 10123).
research-first's merge of base pilot keeps 10123: both features' clauses to agents/pilot.md measured together, under it.
short-by-default S2 raised it from 10123 to the measured 10208 (L9): "Writing to the user" names what the decision needs and the general answer, 89 (10119 to 10208) net of §3's dropped "the evidence".
short-by-default fix lowered it from 10208 to the measured 10196 (L9): "its reasons, options and cases come on request" went, and step 9 says QA edits its QA comment, 12.
short-by-default QA fix raised it from 10196 to the measured 10219.5 (L9): deck_post's `longer` field, the walkthrough body cap's backdoor (itm_03d153719048), 23.5.
bigger-jobs S2 raised it from 10219.5 to the measured 10250.5 (L5): §3 names grilling's build-now rule, 27.5; the first turn reads `brief: true` then by `id`, 12; step 7's rails lose the count, net -8.5.
bigger-jobs fix raised it from 10250.5 to the measured 10297.25 (L5): step 6 builds a found issue a crew agent reports as an added slice, naming the build-now rule, 46.75.
bigger-jobs QA fix (2026-10-11) lowered it from 10297.25 to the measured 10296.75 (L5): step 6 builds a found issue whoever finds it, not only one a crew agent reports, -0.5.
bigger-jobs QA fix 2 (2026-10-11) raised it from 10296.75 to the measured 10327.5 (L5): step 6 never queues a found issue that stands between a spec line and its evidence, 30.75.
session-row S2 (2026-10-12) raised it from 10296.75 to the measured 10318.25 (A3): deck_read's `messages` property, the read window, 21.5.
session-row S4 (2026-10-12) raised it from 10318.25 to the measured 10345.5 (A3): the first-turn and step 6 reads name a `messages` window, and Yellow names green first with no yellow open, 27.25.
session-row fix (2026-10-12) lowered it from 10345.5 to the measured 10340.25 (A3): the first-turn read drops "the window you need", -5.25.
bigger-jobs QA fix 2 (2026-10-11) raised it from 10296.75 to the measured 10327.5 (L5): step 6 never queues a found issue that stands between a spec line and its evidence, 30.75.
landing bigger-jobs on pilot (2026-10-12) raised it from 10340.25 to the measured 10371 (L5): the session-row chain and the bigger-jobs chain together, 30.75.
clean-landing S10 (2026-10-12) lowered it from 10371 to the measured 10369.5 (L9, L10): step 9 retries a `pr ready failed`, paid by the close's prune and `feat/<slug>` clauses, -1.5.
pilot-fork S9 (2026-10-12) raised it from 10369.5 to the measured 10465.25 (spec 9, L12, L13): brief.md carries the run remote, and the close runs `pilot branches prune` after the merge, only when every listed branch carries the run's slug, with the backlog a human step, 95.75.
pilot-fork red prose (2026-10-13, itm_2ecda9e7c405) lowered it from 10465.25 to the measured 10464 (L12): the close names the backlog step per slug, -1.25.
gate-no-stall S3 (2026-10-13) raised it from 10464 to the measured 10472.5 (L6): step 9's `pr ready failed` is the deck's blocked item and a denied call is never retried, not a `gh pr ready` retry, 8.5.
gate-no-stall S6 (2026-10-13) raised it from 10472.5 to the measured 10494.75 (L8, A2): step 9 runs `pilot integrate --default` before the gate2 and posts the sha it prints, 22.25.
verdict-pass S3 (2026-10-13) raised it from 10494.75 to the measured 10632.75 (spec 2, 4, 5, 7; L3, L7, A2, A5): step 3's verdict pass and the gate1 body naming every A‹n› beside its verdict, net of the informal "assumed default" sentence it replaces, 138.
yellow-lane S13 (2026-10-14) raised it from 10632.75 to the measured 10775.25 (spec 6, 7, 11, 21, 22, 25): a proposal is flagged and unticketed, a promising reply carries `promise: true`, a blocked step goes up blocking as `Blocked: <command>`, and friction is the record's rows with four drains and no `report.friction` sent, 142.5.
yellow-lane S10 (2026-10-14) raised it from 10775.25 to the measured 10821.75 (spec 20, 21; L8, A6): deck_status's `friction` property, the two row shapes appended with the newest 40 kept, 46.5.
yellow-lane S11 (2026-10-14) raised it from 10821.75 to the measured 10828 (spec 23; L8, A7): deck_status's `report` description says friction is never sent, the deck ranking it from the record's rows, 6.25.
yellow-lane S17 (2026-10-14) raised it from 10828 to the measured 10838 (spec 14, 25; L3, L9): the states read red planning and green concluding, and a blocking question refuses its ticket's gate2 on post and on the Sign-off press alike, 10.
cheaper-crew S4 (2026-10-14) raised it from 10838 to the measured 11003.75 (spec 6, 7, 8, 9; L2, A2): the Models table gains a Why per row, the implementer's Sonnet on a precise slice and the two Haiku helpers, and the Briefs copy the slice's Model line, 165.75.
report-record S4 (2026-10-14) raised it from 11003.75 to the measured 11063.75 (spec 6, 8; L4, A3): the worktrees reply is the only reply on a closing report, an ask goes up as its own question or walkthrough before it, a user's words on it are never relayed or acted on (ADR 0148), and the friction section is picked with Add on Tickets or in the chat, 60.
three-lanes S8 (2026-10-15) raised it from 11063.75 to the measured 11112.25 (spec 8, 19; L6, L7, L12): Yellow's Concluding hands the ticket to QA from `need`, never two QA agents on one ticket, and step 9 has QA post the gate2 and names the landing wake, net of the gate2 body and "the user signs again" it drops, 48.5.
three-lanes S9 (2026-10-15) lowered it from 11112.25 to the measured 10985 (spec 9, 11; L5, A9): the architect posts and records its own stashed questions and writes brief.md, so step 2 hands it the trailer, footer and flakes and step 3 takes an architect's thread by the pass with `to: "pilot"` and tells it Gate 1 is posted, net of the brief.md paragraph that moves to the architect, 127.25.
three-lanes S10 (2026-10-15) raised it from 10985 to the measured 11035.25 (spec 10, 11; L3): Yellow names the three lanes and fills each of the pilot's from `nextTicketOf`'s pick for its stage, the Legend says the prose calls each by its stage, and the remaining stage colours in the pilot and ticket-making become stage words, 50.25.
co-pilot-tickets S1 (2026-10-16) raised it from 11035.25 to the measured 11035.75 (L5, L7): the spawn address pilot-co-pilot is one character longer than the old one, in three places, 0.5.
co-pilot-tickets S3 (2026-10-16) raised it from 11035.75 to the measured 11040.25 (spec 1, 6; L5, L7): the rename to co-pilot, three letters longer, across the pilot's prompt and its deck tool schemas, 4.5.
co-pilot-tickets S4 (2026-10-16) raised it from 11040.25 to the measured 11063.25 (spec 2, 6; L5, L7): the rename to ticket, two letters longer, across the pilot's prompt and its deck tool schemas, 23.
co-pilot-tickets S5 (2026-10-17) raised it from 11063.25 to the measured 11072.75 (spec 3; L6, L9): the stored spellings flip, kind `ticket`, the `ticket` field and `?ticket=`, in the pilot's prompt and the deck_post schema, 9.5.
blocked-yellow-yields S7 (2026-10-17) raised it from 11072.75 to the measured 11218.5 (spec 6, 8, 9, 11; L3, A4): Yellow closes a moot `Blocked:` item with `Moot: <why>`, and the yield reads the deck's `Paused <id>` line, sends the pause, takes the next runnable ticket and resumes on the answer or a `Moot:` close of a pausing `Blocked:` item, 145.75.
blocked-yellow-yields fix (2026-10-17) raised it from 11218.5 to the measured 11283.75 (spec 8; A5): the pilot names the three call shapes auto mode refuses, `pilot land` from a co-pilot among them, and that a refused file edit goes to the user as one question with its default, 65.25.
gate2-frees-lane S9 (2026-10-17) raised it from 11283.75 to the measured 11441.5 (spec 5, 6; L2-L7, A1, A2): the press frees the lane and the deck lands it with no `pilot landing`, retries ready and writes the closing report, whose `report due` takes one `Findings:` reply carrying the findings, human steps and worktrees, and a conflict gets `Resolving`, a resolver on a fix brief in `landing.conflict.dir`, a fresh reviewer and `Land again` or one blocked question and any other `NOT landed` signed again, net of the report body and the landing wait it drops, 157.75.
main-never-red S4 (2026-10-17) raised it from 11441.5 to the measured 11496.5 (spec 3; L6): "The shape of a run" gates trivial work in full once on its final state, opened `--draft` and marked ready only on the user's Sign off, 55.
lander S1 (2026-10-18) lowered it from 11496.5 to the measured 11442.75 (spec 1; L2): step 9's resolver paragraph becomes one spawn of `pilot-lander` with the gate2 id, whose trade-off is one question, net of the Models row and the `Agent(...)` entry it adds, 53.75.
lander S8 (2026-10-18) raised it from 11442.75 to the measured 11485.75 (spec 5; A1): a `lander due` line asks for the spawn, and at the hand-off or with no room in `pilot budget` the lander queues for the next session's first prompt, 43.
lander S10 (2026-10-18) lowered it from 11485.75 to the measured 11388.75 (spec 4, 5, 8; L12, A2): step 9 spawns a lander on every press and every `NOT landed`, which prunes, posts the closing report, sets `finished` and hands back one line the `Findings:` reply quotes, net of the second Sign off, Ending a run's branch prunes and the report body the pilot no longer describes, 97.
lander principles fix (2026-10-19) raised it from 11388.75 to the measured 11400 (A1): with no room in `pilot budget` the pilot spawns the due lander as soon as a slot frees, 11.25.
prose-concision S1 (2026-10-19) lowered it from 11400 to the measured 11399.25 (spec 1, 5; L1, L2): "Writing to the user" carries the concision sentence, and the line-5 cuts pay for it, net of the short-deck clause, "in chat or on the deck" and "the answer itself, then", 0.75.
landing-keeps-worktrees S3 (2026-10-19) raised it from 11399.25 to the measured 11455.75 (spec 3, 4, 5; L5-L7): the cd shape in Bash, `git -C <dir>` or `cd <dir> && { …; }` and never `cd <dir>; …` and the Moot clause, the prune left to the lander, 56.5.
one-integration-line S9 (2026-10-19) lowered it from 11455.75 to the measured 11415.5 (spec 3, 6; A1, A2): the feature PR targets `pilot`, step 9 runs `pilot integrate --trial` and drops the `pr ready failed` retry, and the closing report's first step is the main PR, not the merge-first order, 40.25.
held-handoff S4 (2026-10-20) raised it from 11455.75 to the measured 11484.5 (spec 5; L7): the first-turn rule adopts a co-pilot the notice says is live, `SendMessage` it and spawn none, and on no answer `deck_ticket release`, then spawn, 28.75.
short-path S3 (2026-10-20) raised it from 11455.75 to the measured 11469.75 (spec 2; A2): deck_post's `surface: { type: 'boolean', description: 'gate1 only' }`, 14.
defender-dev-drive S4 (2026-10-19) raised it from 11455.75 to the measured 11522 (spec 5; L1, L3, L4): step 1 posts one unticketed, non-blocking walkthrough of `pilot doctor defender due`'s printed lines on its exit 0 and records it with `advised <item id>`, 66.25.
defender-dev-drive principles fix (2026-10-20) raised it from 11522 to the measured 11563 (QA J1): the walkthrough's body is one line saying why it shows (`fail`, or `cannot tell` without an administrator) and that both steps are the user's to run as administrator, if they choose, 41.
defender-dev-drive landing (2026-10-20) set it to the measured 11522.75 on top of one-integration-line S9: S9's 40.25 cut and defender-dev-drive's 107.25 both stand, 11415.5 + 107.25.
Merge origin/main into feat/held-handoff (2026-10-20) set it to the measured 11591.75 (A3): both sides' clauses to agents/pilot.md, measured together.
held-handoff landing (2026-10-20) set it to the measured 11551.5 on top of the defender-dev-drive landing: held-handoff S4's 28.75 stands beside S9's cut, 11522.75 + 28.75.
Merge origin/main into feat/short-path (2026-10-20) set it to the measured 11574 (A3): both sides' clauses to agents/pilot.md, measured together.
Merge origin/pilot into feat/short-path (2026-10-20) set it to the measured 11533.75 on top of the pilot's defender-dev-drive landing: the pilot's 11522.75 and short-path's 11 (its tool field and its short-path gate2 clause) both stand.
short-path landing (2026-10-20) set it to the measured 11562.5 on top of the held-handoff landing: held-handoff's 11551.5 and short-path's 11 both stand, 11551.5 + 11.
Merge origin/main into feat/notifications-seen (2026-10-21) kept the measured 11562.5: the merged tree measures it exactly, main's 11591.75 line predates the landings above.
architect-runs-red S3 (2026-10-21) raised it from 11562.5 to the measured 11572.5 (spec 4; L2): deck_ticket's `verdicts` action and its `verdicts: { type: 'string' }`, 10.
architect-runs-red S4 (2026-10-21) raised it from 11572.5 to the measured 11659.75 (spec 1, 3, 4, 7; L2, A1; ADR 0169): step 3's two-call handover, the verdict message's line shape, the record-first rule for a pilot-posted gate1 and the wait on the hand-back, net of the Gate 1 git paragraph and the answer-recording paragraph they replace, 87.25.
architect-runs-red fix round (2026-10-21) raised it from 11659.75 to the measured 11675 (F1): deck_status's `author: AUTHOR`, so the hook's stamp reaches the architect refusal, 15.25.
pilot-develop-line S6 (2026-10-21) raised it from 11675 to the measured 11692.25 (spec 4a; L6): deck_status's `base: { type: 'string', maxLength, description: 'pilot or feat/<N>' }`, 17.25.
walkthrough-surface S5 (2026-11-16) raised it from 11692.25 to the measured 11715 (spec 8): deck_post's `shell: { type: 'string', description }`, 22.75.
blocking-close S3 (2026-11-16) raised it from 11692.25 to the measured 11721.75 (spec 4, 5; L1-L3, ADR 0178): the close rule covers any blocking question, never a gate, walkthrough or proposal, with `Moot: <why>` or `Assumed: <what>`, takes another agent's thread back first, and leaves a needed or reopened answer to the user, 29.75 (measured 11692 to 11721.75).
fundamentalist-decisions S2 (2026-10-21) raised it from 11562.5 to the measured 11662.25 (spec 6, 7; L4-L6, A1): step 7's brief passes the artefact's path, each drop or simplify row is one `findings` line id first, and a kept finding that moves a decision is always a question the run does not wait on, 104 (11558.25 to 11662.25 at eedd7b7a).
fundamentalist-decisions fix (2026-10-21) raised it from 11662.25 to the measured 11681.75 (spec 6): step 7 sends the user's answer to QA as a user find once QA is the branch's writer, 19.5.
Carry of feat/fundamentalist-decisions onto the new main (2026-10-21) set it to the measured 11797: architect-runs-red's 11675 plus fundamentalist-decisions' 119.25 sum to 11794.25; the merged pilot.md measures 11797.
Merge of origin/pilot 6ea49cac into feat/fundamentalist-decisions (2026-11-16) set it to the measured 11815.5 (spec 6, 7): pilot-develop-line S6's 11692.25 and this feature's step-7 lines both stand; the merged pilot.md measures 11815.5.
Merge origin/pilot into feat/walkthrough-surface (2026-11-16) set it to the measured 11741.25 on top of the blocking-close landing: walkthrough-surface's `shell` field and blocking-close's close rule both stand, measured together.
Landing of feat/fundamentalist-decisions onto pilot 05074a62 (2026-11-16) set it to the measured 11845.25 (spec 6, 7): blocking-close S3's 29.75 and this feature's 123.25 over pilot-develop-line S6's 11692.25 sum to 11845; the merged pilot.md measures 11845.25.
Merge origin/pilot into feat/walkthrough-surface (2026-11-16) set it to the measured 11864 on top of the crew-tests-behaviour landing: the pilot's 11845.25 and walkthrough-surface's `shell` field both stand, measured together.
deck-writes-github S3 (2026-11-16) raised it from 11864 to the measured 11871 (spec 3): deck_post's bare `comment: { type: 'string' }`, 7.
crew-refusals S2 (2026-11-19) raised it from 11871 to the measured 11914.5 (spec 3, 4; L4, L5): the two SHELL_RULES sentences, net of the "a kill bundled with a read in one command" clause they replace, 76 measured from 11838.5.
recut-decision S3 (2026-11-20) raised it from 11914.5 to the measured 11936.25 (spec 1, 4; L3): the **Drift** paragraph, net of the **Re-cut** one it replaces, 21.75.
recut-decision principles round (2026-11-20) raised it from 11936.25 to the measured 11942.75 (F4): the Drift paragraph names `git merge <remote>/pilot`, never a rebase, 6.5.
human-steps S3 (2026-11-20) raised it from 11942.75 to the measured 11966.75 (spec 7; L5, A1): deck_status's `step: { type: 'string', maxLength: 300, description }`, 24.
human-steps S4 (2026-11-20) lowered it from 11966.75 to the measured 11962.75 (spec 2, 7; A1): "Ending a run" sends each human step with deck_status `step` as it arises, and the Findings: reply carries none, net -4.
ci-gate S5 (2026-11-20) raised it from 11942.75 to the measured 11949.5 (spec 4; L6): deck_post's bare `checks: { type: 'string' }`, 6.75.
ci-gate S7 (2026-11-20) raised it from 11949.5 to the measured 12005.75 (spec 3; L4, L10): step 5's short path runs `pilot checks <sha7> --wait` after integrate and routes red as `failed gate:`, 56.25.
Merge origin/pilot d282a698 into feat/human-steps (2026-11-20) set it to the measured 12035 (about 9 of it the steps-thread line naming land's feature PR step): human-steps' step field and Findings cut and ci-gate's checks field and short-path wait all stand, measured together.
two-devices S3 (2026-11-21) raised it from 12035 to the measured 12069.5 (spec 1, 2a; L8): step 1 runs `pilot doctor slug <slug>` before naming a slug and links OPERATING.md's two-devices section, 34.5.
ui-design-workflow S9 (2026-11-22) raised it from 12069.5 to the measured 12140.25 (spec 2, 9, 14; L8): step 4's Shape the look, a Look notes and a Design notes paragraph, 79.5 (12060.75 to 12140.25).
handoff-no-wait S1 (2026-11-23) lowered it from 12069.5 to the measured 12053 (spec 1; L2): the hand-off pause's queued-release clause goes, and the hand-off section says a live co-pilot is sent nothing, net -4.
handoff-no-wait S5 (2026-11-23) raised it from 12053 to the measured 12066.5 (spec 3, 4; L5): the first-turn rule sends a live co-pilot the notice's `resync` line by its id if it names one, 13.5.
Merge origin/pilot 8391b00 into feat/handoff-no-wait (2026-11-23) set it to the measured 12143.75 (L8, L2, L5): ui-design-workflow's step 4 paragraphs and handoff-no-wait's hand-off and first-turn edits both stand, measured together.
pr-overview S3 (2026-11-25) raised it from 12143.75 to the measured 12159.75 (spec 3; A6, L6): the trivial-work PR body opens with a `## Overview` written per `skills/pr-overview`, 16.
handoff-self-close S1 (2026-11-25) lowered it from 12143.75 to the measured 12142 (spec 7): the crew-handoff clause says the deck closes a ticketed one, and the pilot replies to a press only once it has briefed, -1.75.
Merge origin/pilot into feat/pr-overview (2026-11-25) set it to the measured 12158 (spec 3, 7): pr-overview's `## Overview` clause and handoff-self-close's crew-handoff edit both stand, measured together.
prune-worktrees S6 (2026-11-27) raised it from 12158 to the measured 12165.5 (spec 3, 5; L1, A1): the shell rule removes with `pilot worktrees remove` and a brief's worktree is made by `pilot worktrees add --run`, net of the steps thread's kept-tree clause, 7.5 measured on the drift merge's wording.
debugging-workflow S5 (2026-12-01) raised it from 12165.5 to the measured 12402.75 (spec 1, 11, 13; L2, L11): `## A problem goes to the analyst` (the scope line, the open-analysis check before spawning, closing a state thread left open), the `Agent(...)` entry and the Models row, 237.25.
debugging-workflow fix round (2026-12-01) raised it from 12402.75 to the measured 12404.25 (spec 1, L10): the open-analysis check reads the owner `problem-analyst`, as the deck enforces it, not the title, 1.5.
debugging-workflow Gate 2 (2026-12-01) raised it from 12404.25 to the measured 12470 (spec 8): the analyst paragraph offers a `no cause:` message's strategies as ticket proposals, 65.75.
opportunity-analyst S3 (2026-12-03) raised it from 12470 to the measured 12488.25 (spec 3, L1): the Agent(...) entry and the Models row of the opportunity analyst, 18.25.
opportunity-analyst S4 (2026-12-03) raised it from 12488.25 to the measured 12610.5 (spec 1; L2, L3): the analyst paragraph checks a `handover:` against the logbook it briefed and spawns the opportunity analyst with the case, its causes fenced as evidence, 122.25.
opportunity-analyst fix round (2026-12-03) raised it from 12610.5 to the measured 12647.25 (spec 1; L2, L3): the analyst paragraph names the `case:` message, checks the span from the first entry and the `## Decide` estimates, and fences the causes as a headed block, 36.75.
opportunity-analyst QA fix (2026-12-03) raised it from 12647.25 to the measured 12654 (spec 3; R1): the brief gives the opportunity analyst a logbook path of its own in the scratchpad, 6.75.
author-passthrough S2 (2026-12-03) raised it from 12654 to the measured 12712.5 (spec 2; L3, L4, A1): the line naming `author: "pilot:pilot"`, 12, and the AUTHOR description on its six deck tools, 46.5, measured from 12469.25, 57.75.
process-records S1 (2026-12-04) raised it from 12712.5 to the measured 12718 (spec 1): the `qa` field on deck_status, `{branch, worktree, url, dir?, pid?, command?}`, 5.5 over the old pin, after the description was cut to the field list from 12744.25.
process-records S3 (2026-12-04) raised it from 12718 to the measured 12730 (spec 5; A1): the QA-on-demand clause sends a resumed QA's `qa refs:` line to `deck_status` `qa`, 12.
blocking-bar S2 (2026-12-04) raised it from 12712.5 to the measured 12729.25 (spec 2; L1, L2, A2): a blocking question's body names its `Bar:` line, and a co-pilot's question is no longer blocking by role, 16.75.
blocking-bar S4 (2026-12-04) raised it from 12729.25 to the measured 12781.5 (spec 7; L7, A1): a `Blocked:` item the deck closes `Assumed: Skip it` leaves its step undone, no other command for its effect, evidence `skipped <item id>`, Gate 2 lists it, 52.25.
blocking-bar fix round (2026-12-04) raised it from 12781.5 to the measured 12788.25 (F4): the blocked-step sentence says it recommends `Skip it`, 6.75.
```

### pilot-explorer

```text
research-first S1 raised the explorer's from 2209 to the measured 2409 (L5): `## A research brief` cost 200.5 (2208.5 to 2409), 41 of it the security-review sentence on fetched pages and queries.
short-by-default S2 raised it from 2409 to the measured 2469 (L9): `## Voice` names what the decision needs and the general answer, and the thread reply drops its evidence, 60 (2409 to 2469).
short-by-default fix lowered it from 2469 to the measured 2466.5 (L9): the thread reply is "the answer" with no paths or evidence, those going to `main`, 2.5.
architect-deeper S2 (2026-10-18) pinned the architect at the measured 9264.25 (spec 6; L5): it had no pin, its own share 8961 (8960.75) at 1506373f; `## Depth first`, the red-team pass, the bar in item 2 and the check on `architecture.md` in item 8 cost 303.5.
prose-concision S1 (2026-10-19) lowered the explorer's from 2466.5 to the measured 2463.25 (spec 1, 5; L1, L2): the concision sentence lands in `## Voice` and the line-5 cuts pay for it, net of the state parenthetical and the per-agent objects of the longer-is-right sentence, 3.25.
prose-concision S1 (2026-10-19) lowered the architect's from 9264.25 to the measured 9239 (spec 1, 5; L1, L2): the concision sentence lands in `## Voice` and the line-5 cuts pay for it, net of the narrate tail, the state parenthetical, the trailing "on request" and the per-agent objects, 25.25.
landing-keeps-worktrees S3 (2026-10-19) raised the architect's from 9239 to the measured 9287.5 (spec 4; L5): the cd shape in Bash, `git -C <dir>` or `cd <dir> && { …; }` and never `cd <dir>; …`, 48.5.
prose-concision principles fix (2026-10-19) raised the explorer's from 2463.25 to the measured 2465 (L1): "a gap against Gate 1" for "a Gate 1 walk" in the longer-is-right sentence, 1.75.
landing-keeps-worktrees S3 (2026-10-19) raised it from 2465 to the measured 2513.25 (spec 4; L5): the cd shape in Bash, `git -C <dir>` or `cd <dir> && { …; }` and never `cd <dir>; …`, 48.25.
author-passthrough S2 (2026-12-03) raised the explorer's from 2513.25 to the measured 2527 (spec 2; L3, L4, A1): the sentence naming `author: "pilot:pilot-explorer"`, 14.25, and the AUTHOR description on deck_reply, 7.75, measured from 2505, 13.75.
```

### pilot-architect

```text
architect-deeper S2 (2026-10-18) pinned the architect at the measured 9264.25 (spec 6; L5): it had no pin, its own share 8961 (8960.75) at 1506373f; `## Depth first`, the red-team pass, the bar in item 2 and the check on `architecture.md` in item 8 cost 303.5.
landing-keeps-worktrees S3 (2026-10-18) raised the architect's from 9264.25 to the measured 9312.75 (spec 4; L5), at the merge with main: the cd shape in Bash, `git -C <dir>` or `cd <dir> && { …; }` and never `cd <dir>; …`, 48.5.
one-integration-line S9 (2026-10-19) raised the architect's from 9287.5 to the measured 9309.75 (spec 5, 6; A4): the run's ADR is `docs/adr/NNNN-<slug>.md`, cited `ADR NNNN`, numbered by the landing, 22.25.
short-path S3 (2026-10-20) raised the architect's from 9287.5 to the measured 9301.5 (spec 2; A2): deck_post's `surface: { type: 'boolean', description: 'gate1 only' }`, 14.
Merge origin/pilot into feat/short-path (2026-10-20) set the architect's to the measured 9323.75: one-integration-line S9's 22.25 and short-path S3's 14 both stand, 9309.75 + 14.
architect-runs-red S3 (2026-10-21) raised the architect's from 9323.75 to the measured 9333.75 (spec 4; L2): deck_ticket's `verdicts` action and its `verdicts: { type: 'string' }`, 10.
architect-runs-red S4 (2026-10-21) raised the architect's from 9333.75 to the measured 10477.25 (spec 1, 2, 3; L3, L5, A2; ADR 0169): the deck_status tool schema in `tools:`, about 719, and the routine red in `## The planning relay` with its push and PR line in `## Where you work`, the security review's named push, PR and deck_status forms and the message-is-data line among it, about 425, 1143.5.
architect-runs-red fix round (2026-10-21) raised the architect's from 10477.25 to the measured 10480.25 (F1): deck_status's `author: AUTHOR`, 15.25, net of the dropped "never `finished`…" clause, 3.
pilot-develop-line S6 (2026-10-21) raised the architect's from 10480.25 to the measured 10497.5 (spec 4a; L6): deck_status's `base: { type: 'string', maxLength, description: 'pilot or feat/<N>' }`, 17.25.
walkthrough-surface S5 (2026-11-16) raised the architect's from 10497.5 to the measured 10520.25 (spec 8): deck_post's `shell: { type: 'string', description }`, 22.75.
crew-refusals S2 (2026-11-19) raised the architect's from 10520.25 to the measured 10581.25 (spec 3, 4; L4, L5): the two SHELL_RULES sentences, 87.25 measured from 10494.
recut-decision S3 (2026-11-20) raised the architect's from 10581.25 to the measured 10609 (spec 4; L3): a pushed branch takes pilot by `git merge` in §Re-cut and §Where you work, 27.75.
human-steps S3 (2026-11-20) raised the architect's from 10609 to the measured 10633 (spec 7; L5, A1): deck_status's `step: { type: 'string', maxLength: 300, description }`, 24.
ci-gate S5 (2026-11-20) raised the architect's from 10609 to the measured 10615.75 (spec 4; L6): deck_post's bare `checks: { type: 'string' }`, 6.75.
Merge origin/pilot d282a698 into feat/human-steps (2026-11-20) set the architect's to the measured 10634.25: human-steps' `step` and ci-gate's `checks` both stand.
ui-design-workflow S9 (2026-11-22) raised the architect's from 10634.25 to the measured 10681.75 (spec 10, 14; L8): step 5's `Fonts:`, `Colour means:` and `Reference:` lines and a Design notes paragraph, 47.75 (10634 to 10681.75).
pr-overview S3 (2026-11-25) raised the architect's from 10681.75 to the measured 10694.5 (spec 1; A1, L6): the artefact opens with `## Overview`, written per `skills/pr-overview`, 12.75.
Merge feat/pr-overview into pilot 9ce92c8 (2026-11-26) set the architect's to the measured 10696 (spec 1): pr-overview's `## Overview` line and user-pilot-branch S8's "your pilot branch" wording both stand, measured together.
prune-worktrees S6 (2026-11-27) raised the architect's from 10696 to the measured 10767.5 (spec 3, 5; L1, A1): the design and feat trees by `pilot worktrees add --run`, a re-cut's re-add from `<remote>/design/<slug>` and the shell rule's `pilot worktrees remove`, 71.5.
api-design-skill S1 (2026-12-02) raised the architect's from 10767.5 to the measured 10800 (spec 3, 4; A1): `## Read before you design` sends a design that adds or changes an API to `skills/api-design/SKILL.md` and has §3 name the whole surface, 33 measured from 10767.
api-design-skill fix (2026-12-02) raised the architect's from 10800 to the measured 10805.5 (F1): the read path takes `${CLAUDE_PLUGIN_ROOT}/`, 5.5.
red-tip-fix S2 (2026-12-03) raised the architect's from 10805.5 to the measured 10827 (spec 5): step 2 runs `pilot test --since <remote>/<base>` before its push, and the routine red's Bash names `pilot test`, 21.5.
author-passthrough S2 (2026-12-03) raised the architect's from 10827 to the measured 10880.25 (spec 2; L3, L4, A1): the sentence naming `author: "pilot:pilot-architect"`, 14.5, and the AUTHOR description on its five deck tools, 38.75, 53.25.
process-records S1 (2026-12-04) raised the architect's from 10880.25 to the measured 10885.75 (spec 1): the `qa` field on deck_status, 5.5 over the old pin, after the description was cut to the field list from 10912.
```

### pilot-qa

```text
research-first S2 raised QA's from 4357.25 to the measured 4403.75 (L5): the research clause in "## The procedure" and `pilot:pilot-explorer` in the child list cost 48.25 (4355.5 to 4403.75).
The research-first fix round raised it to the measured 4414 (L5): naming the research list's file, `skills/grilling/SKILL.md`'s *Finding facts* paragraph, instead of "the grilling skill's research list" cost 10.25 (4403.75 to 4414).
short-by-default S3 raised it to the measured 4513.25 (L9): the QA comment posted before the walkthrough with `--body-file` and no credential value, the summary body, the `--edit-last` sign-off step and the Voice's content and general-answer sentences cost 99.25 (4414 to 4513.25).
short-by-default fix raised it to the measured 4542.25 (L9): the comment's id recorded when posted and the sign-off's `gh api -X PATCH` by that id, never `--edit-last`, and the security review's "never a credential's value" on that edit cost 29 (4513.25 to 4542.25).
short-by-default QA fix raised it to the measured 4583.5 (L9): the walkthrough rule's `longer` sentence and deck_post's `longer` field, the body cap's backdoor (itm_03d153719048), cost 41.25 (4542.25 to 4583.5).
bigger-jobs S4 raised it to the measured 4610 (L5): the read-only pass names grilling's build-now rule for a found issue, and children go from two to three at once, 26.5 (4583.5 to 4610).
session-row S2 (2026-10-12) raised it to the measured 4631.5 (A3): deck_read's `messages` property, the read window, 21.5 (4610 to 4631.5).
session-row S4 (2026-10-12) raised it to the measured 4647.25 (A3): the walkthrough read names a `messages` window, 15.75 (4631.5 to 4647.25).
session-row fix (2026-10-12) lowered it to the measured 4638.75 (A3): the walkthrough read drops "the replies since your last read", -8.5 (4647.25 to 4638.75).
three-lanes S8 (2026-10-15) raised it to the measured 4818 (spec 8, 11; L6, L12): `## Concluding` carries the ticket from the pilot's `need` to the Gate 2 press, one QA per ticket, with `pilot integrate --default`, the gate2's run-report body and `signed <id>` to its addressee, 181 (4637 to 4818).
co-pilot-tickets S3 (2026-10-16) raised it from 4818 to the measured 4820 (spec 1, 6; L5, L7): the rename to co-pilot, three letters longer, across QA's prompt, 2.
co-pilot-tickets S4 (2026-10-16) raised it from 4820 to the measured 4826.5 (spec 2, 6; L5, L7): the rename to ticket, two letters longer, across QA's prompt and its deck tool schemas, 6.5.
co-pilot-tickets S5 (2026-10-17) raised it from 4826.5 to the measured 4830 (spec 3; L6, L9): the stored spellings flip, the `ticket` field in QA's prompt and the deck_post schema, 3.5.
blocked-yellow-yields S7 (2026-10-17) raised it from 4830 to the measured 4844.75 (spec 8; A5, the slice's security review): Blockers sends a refused file edit up as one question with its default, 14.75.
implementer-gate-steps S3 (2026-10-18) raised it from 4844.75 to the measured 4899.25 (spec 1, 5b, 9; L1, L7): L1's edit rule in "Where you work" and the suite gate's `run_in_background` or 600000 ms timeout, its log read to the counts, 54.5.
lander S5 (2026-10-18) raised it from 4899.25 to the measured 4939.5 (spec 2, 3; L6): `## Concluding` sends integrate --default's lander line to its addressee and posts the gate2 only on the lander's `clean at <sha>`, 40.25.
lander principles fix (2026-10-19) raised it from 4939.5 to the measured 4945 (8b, L12): on the press the deck lands it and the lander posts the report the deck fills, 5.5.
prose-concision S1 (2026-10-19) lowered it from 4945 to the measured 4942.25 (spec 1, 5; L1, L2, A2): the concision sentence lands in `## Voice` and the line-5 cuts pay for it, net of the state parenthetical, "Deck posts" and the per-agent objects, 2.75.
prose-concision principles fix (2026-10-19) raised it from 4942.25 to the measured 4944 (L1): "a gap against Gate 1" for "a Gate 1 walk" in the longer-is-right sentence, 1.75.
landing-keeps-worktrees S3 (2026-10-19) raised it from 4944 to the measured 4992.25 (spec 4; L5): the cd shape in Bash, `git -C <dir>` or `cd <dir> && { …; }` and never `cd <dir>; …`, 48.25.
one-integration-line S9 (2026-10-19) lowered it from 4992.25 to the measured 4992 (spec 6; A1, A2): `## Concluding` runs `pilot integrate --trial` for `--default`, and the landing, not the pilot, merges the feature PR, 0.25.
short-path S3 (2026-10-20) raised it from 4992.25 to the measured 5004.75 (spec 2; A2): deck_post's `surface: { type: 'boolean', description: 'gate1 only' }`, 12.5.
Merge origin/pilot into feat/short-path (2026-10-20) set it to the measured 5006: both sides' changes to QA's prompt and tools, measured together.
audit-f2-f3 S1 (2026-10-21) raised it from 5006 to the measured 5022.25 (spec 4): the read-only pass's "Probe a PR command under `eval "$(pilot gh-stub)"`, never real GitHub.", 17.75.
audit-f2-f3 S2 (2026-10-21) raised it from 5022.25 to the measured 5083.5 (spec 2; L5): the read-only pass reruns a red alone once with `node --test <file>` and calls it `flake` or `regression` in the PR comment, 61.25.
walkthrough-surface S5 (2026-11-16) raised it from 5083.5 to the measured 5106.25 (spec 8): deck_post's `shell: { type: 'string', description }`, 22.75.
deck-writes-github S3 (2026-11-16) raised it from 5106.25 to the measured 5113.25 (spec 3): deck_post's bare `comment: { type: 'string' }`, 7.
crew-refusals S2 (2026-11-19) raised it from 5113.25 to the measured 5121.75 (spec 3, 4; L4, L5): the two SHELL_RULES sentences, 87.25 measured from 5034.5, 8.5 over the old pin.
ci-gate S5 (2026-11-20) raised it from 5121.75 to the measured 5128.5 (spec 4; L6): deck_post's bare `checks: { type: 'string' }`, 6.75.
ci-gate S7 (2026-11-20) raised it from 5128.5 to the measured 5168.25 (spec 4; L10): `## Concluding` runs `pilot checks <sha> --wait` before the gate2 and posts its line as `checks`, 39.75.
ui-design-workflow S6 (2026-11-22) raised it from 5168.25 to the measured 5183.75 (spec 4, 11; L8): "On any surface load `pilot:ui-design` and walk its checklists.", 15.75 (5168 to 5183.75).
ui-design-workflow S9 (2026-11-22) raised it from 5183.75 to the measured 5257.5 (spec 6, 9; L8): the difference-list question named by `Differences:` before the walkthrough, and a Look notes paragraph, 73.75.
ui-design-workflow fix round (2026-11-22) raised it from 5257.5 to the measured 5264 (L8): the walkthrough post sets `ticket`, so the Differences refusal runs, 6.5.
pr-overview S3 (2026-11-25) raised it from 5264 to the measured 5293.25 (spec 1; A1, L6): a fix that changes what a user sees rewrites the artefact's `## Overview` per `skills/pr-overview`, 29.25.
prune-worktrees S6 (2026-11-27) raised it from 5293.25 to the measured 5314 (spec 3, 5; L1, A1): the qa tree by `pilot worktrees add --run`, its teardown and the shell rule by `pilot worktrees remove`, 20.75, measured on top of pr-overview's `## Overview` clause.
author-passthrough S2 (2026-12-03) raised it from 5314 to the measured 5357 (spec 2; L3, L4, A1): the line naming `author: "pilot:pilot-qa"`, 12.75, and the AUTHOR description on its four deck tools, 31, measured from 5313.25, 43.
process-records S2 (2026-12-03) raised it from 5357 to the measured 5497.5 (spec 1, 2, 3; L2, L3, L4): the paragraph beside the stop rule naming `$!` as the MSYS pid, `/api/health`, `Start-Process -PassThru`, `Get-NetTCPConnection` and `pilot ps`, 108.75, and its security-review clause that a lookup names an owner, not that it is yours, 31.75.
process-records S3 (2026-12-04) raised it from 5497.5 to the measured 5586.5 (spec 5, 6; A1, A3): the `qa refs:` line QA sends once its scratch deck prints, and the resume probe of `/api/health` against the recorded `pid` and `worktree` (its security review: a pid alone could reuse the user's deck) before it starts one by `command`, 89.
process-records S5 (2026-12-04) raised it from 5586.5 to the measured 5596 (spec 6; A3): the resume probe matches health's `pid` and `dir` (the deck's store directory, which a scratch deck's `root` is not) against the recorded pair, paths compared in lower case, 9.5.
```

### deck_read schema

```text
session-row S2 (2026-10-12) raised it from 467 to the measured 548: the `messages` property (L9), 81.
author-passthrough S2 (2026-12-03) raised it from 548 to the measured 579 (A1): the AUTHOR description, 32 measured from 547.
session-row S2 (2026-10-12) raised it from 467 to the measured 548: the `messages` property (L9), 81.
author-passthrough S2 (2026-12-03) raised it from 548 to the measured 579 (A1): the AUTHOR description, 32 measured from 547.
```
