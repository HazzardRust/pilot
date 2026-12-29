# Every function of the web deck's home cards

Taken from a running scratch deck with made-up data and from `deck/ui/`, before either build started. `screen` means pressed or seen there. Paths are under `deck/ui/`.

| # | Function | Seen |
| --- | --- | --- |
| 1 | Press the title, its thread opens | screen, `render-cards.mjs` `renderCard` |
| 2 | Press the run's name (on the overview), that run's tab opens | screen, `render-cards.mjs` `renderCardRun` |
| 3 | Press the ticket's title in the kind line, the ticket opens | screen, `render-parts.mjs` `renderTicketStanding` |
| 4 | Read the state word: who must act next, coloured for waiting on you, with the pilot, unacknowledged and resolved | screen, `render-cards.mjs` `renderThreadState` |
| 5 | Read the kind in words: Gate 1, Gate 2, user generated, human steps with their number, or the kind's own name | screen, `render-cards.mjs` `renderKind` |
| 6 | See a red "blocking" badge on a question or walkthrough that blocks | screen, `render-cards.mjs` `BLOCKING_BADGE` |
| 7 | Read how long ago the last message was; it moves on by itself each minute | screen, code for the minute: `js/time.mjs` |
| 8 | Read where the ticket stands beside its title: in hand, parked, co-pilot, landing, closed, waiting on your steps, or paused and on what | screen for in hand, parked and paused, code for the rest: `render-parts.mjs` `renderTicketStanding` |
| 9 | Read how many of a steps thread's steps are still owed | screen, `render-cards.mjs` `renderStepsOwed` |
| 10 | See the ticket's state as the stripe's colour: red, yellow, green, blue with no ticket, grey when closed | screen, `deck.css` `[data-accent]` |
| 11 | See the ticket's name set off inside a "Next run:" title | screen, `render-parts.mjs` `titleOf` |
| 12 | Read, on a hand-off that starts the next run, that typing `/clear` starts it | screen, `render-cards.mjs` `renderChainNote` |
| 13 | Read one quiet line saying what the card is for: a gate's, a hand-off's, a crew hand-off's, what the pilot went with while you were away, or what replaced a hand-off | screen, `render-cards.mjs` `renderTypeNote` |
| 14 | Read the start of the body drawn as markdown: headings, bold, lists, tables, code | screen, `render-cards.mjs` `renderPreview` |
| 15 | See "…" under the body when there is more of it | screen, `render-cards.mjs` `renderPreview` |
| 16 | Press a link inside the body, its address opens | screen for the link, code for the press: `markdown.mjs` `renderLink` |
| 17 | Read which open questions a gate or sign-off waits on, each with its default or "no default", and which you have answered | screen, `render-parts.mjs` `renderAsked` |
| 18 | Press one of those questions, it opens | screen, `render-parts.mjs` `renderAsked` |
| 19 | Read which blocked steps were skipped, on a Gate 2 | screen, `render-parts.mjs` `renderAsked` |
| 20 | Press a skipped step's id, its thread opens | screen, `render-parts.mjs` `renderAsked` |
| 21 | Press an answer, it is sent at once without leaving the page; that button reads "sent" and the row stops taking presses | screen, `js/reply.mjs` |
| 22 | See "(recommended)" on the pilot's own pick | screen, `render-parts.mjs` `renderChoice` |
| 23 | Press Assume the default on a blocking card that has one, it is sent | screen, `render-parts.mjs` `renderChoices` |
| 24 | Press Teach me, last in the row and drawn unlike an answer, it is sent | screen, `render-parts.mjs` `renderChoices` |
| 25 | Press Sign off or Not yet, the card asks first; Confirm sends it | screen for asking, code for the send: `render-parts.mjs` `renderConfirmed` |
| 26 | Press Handoff failed, the card asks in that kind's own sentence; Confirm sends it | screen, `render-parts.mjs` `renderHandoffChoices` |
| 27 | Press Escape or anywhere else while a card asks, the buttons come back and nothing is sent | screen, `js/confirm.mjs` |
| 28 | Come back to a card you answered: your answer still reads "sent" and the row stays off until an agent replies | screen, `render-parts.mjs` `renderChoice` |
| 29 | Change your mind on a gate: Not yet stays pressable after Sign off, and Sign off after Not yet | screen for the buttons, `render-parts.mjs` `renderChoices` |
| 30 | Press Reply on a hand-off or a kind the deck does not know, its thread opens at the reply box | screen, `render-cards.mjs` `renderReplyLink` |
| 31 | Press Dismiss on a kind the deck does not know, the card goes at once | screen, `render-cards.mjs` `renderCardQuick` |
| 32 | Press Close on a thread you made, the card asks first; Confirm closes it | screen, `render-parts.mjs` `renderCardClose` |
| 33 | Press Done on a steps card, it closes at once | screen, `render-cards.mjs` `renderCardDone` |
| 34 | Press an audit's or a lesson's own choice, it is sent; neither row has Teach me | screen, `render-parts.mjs` `renderOwnChoices` |
| 35 | Read the deck's reason when it refuses a press | screen, `js/reply.mjs` `resend` |
| 36 | Tell a closed card at a glance: "resolved", a quiet title and no buttons | screen, `render-cards.mjs` `renderCard` |
