# idle-session-start notes

- 2026-12-02: the live store's runs show both incident sessions registered before their let-go (electrical-sales 04:21:26 vs hand-off 04:22:03; pilot 04:23:26 vs 04:24:01). This is why the run registration replaces the ticket's `/api/started` stamp (A1).
- The pilot repo's run registered 2 min after the session's mod start (04:21:21), probably a failed first join while the deck was coming up. It still came before the first wait, because `ensureOnTheDeck` retries at startup.
- `/api/runs` POST registrars: `deck/client.mjs:294` (sessions) and `deck/scratch.mjs:250` (scratch decks only).
- The design worktree named in the brief did not exist; the architect created it with `pilot worktrees add --run idle-session-start`.
