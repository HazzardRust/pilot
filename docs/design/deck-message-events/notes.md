# deck-message-events: design notes

- The ticket's 19 writers are confirmed at db4ac414 (§3). The draft's "caught up" is text inside `pilot land`'s output, not a writer. "Re-cut by this landing" has no writer at the base; its 12 stored lines are history.
- The shared checkout is on `main` (43e59689), which differs from the base: there `noteLaneFilled` also names a due lander. Read the base, never the shared checkout.
- The quiet shape already exists for landing progress (`landOn`, ADR 0111). Reusing it means no `from` check in the codebase learns a new value.
- `lastSaid` (`deck/items.mjs:435`) is used for recency sorting as well as state; S4 reads past quiet messages only in `threadState`'s filter, not in `lastSaid` itself, so card ordering is unchanged. `hooks/lib/deck.js`'s `lastMessage` is used only by waiting reads, so it changes there.
- `deck/items.mjs` is at 799 of the 800-line facades bar: S1 adds one import and replaces line 793 in place; S4 edits line 791's filter in place.
