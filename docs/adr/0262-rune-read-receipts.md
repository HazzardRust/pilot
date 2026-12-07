---
status: accepted
date: 2026-12-07
tags: [rune, deck]
supersedes: []
superseded_by: []
paths: [deck/view/thread.mjs, deck/view/chat.mjs, deck/rune/src/regions/thread.rs, deck/rune/src/regions/chat.rs, docs/design/rune-read-receipts/architecture.md]
---
# Rune shows read receipts

Rune drew no sign that the pilot had taken a reply, though the HTML deck has said "Seen by" under it since crew-waits. So we decided the view carries the receipt as raw data and Rune words and times it: `seenOf` in `deck/view/thread.mjs` returns `{ by, at }` for a user reply with `deliveredAt` and at least one `OWNER_KINDS` kind, `threadView` and `chatView` put it on each message as `seen`, and `regions::thread::seen_line` draws "Seen by pilot · 03:03" (or "Seen by qa and pilot") under it in the thread and in the chat.

- **Raw data, not words (L3).** The view holds kinds and a stamp; Rune words them and, in a later slice, turns the stamp into T+ elapsed (L4) without the server.
- **One kind list.** `OWNER_KINDS` stays in `deck/items.mjs`; Rust never holds a second.
- **Rune only (L2).** The HTML deck already has receipts, so `render-parts.mjs` is untouched.

Rejected:
- A server-rendered "Seen by …" string: it fixes the time server-side against T+.
- Rune reading the store directly: Rune draws views, the deck reads the store.
- Computing receipts in Rust from a raw store field: it needs a second `OWNER_KINDS` list.

**Consequences**:
- The receipt time is the `HH:MM` (UTC) the other Rune times use until the T+ slice replaces them all.

Recorded in `docs/design/rune-read-receipts/architecture.md` (§2 spec 1-5; §5 L2, L3).
