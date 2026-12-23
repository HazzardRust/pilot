---
status: proposed
date: 2026-12-15
tags: [deck, media, store, security]
supersedes: []
superseded_by: []
paths: [deck/media-store.mjs, deck/media-route.mjs, deck/server-routes.mjs, deck/store-items.mjs, deck/ui/render-media.mjs, deck/ui/js/media.mjs, docs/design/deck-media/architecture.md]
---
# Media are files beside the store, found from the URL alone

We decided that a file attached to a thread (an image, audio, video or text) lives as a file under
`<store>/media/<owner>/<med_id>.<ext>`, never in `deck.json`, and that a message carries only a small descriptor
`{id, type, name, bytes, ms?, url}`. Clients upload bytes; agents name local paths the daemon copies; both pass through one
`ingest`. A media GET finds its file from its URL alone, behind the deck secret, with no store read.

## Context

`deck.json` is one file, rewritten whole and backed up on every write, each field capped at 64 KiB, a form at 64 KiB and
JSON at 256 KiB (`deck/store-core.mjs`, `deck/server-wait.mjs`). Media bytes cannot sit in it or ride `/reply`. The
archive's measured faults (a credential scan of every row on each read, a 17 MB view refetched on every change, a worker
building every row to find one) are what a media design must not repeat (`docs/design/deck-media/architecture.md` §3).

## Decision

- **L2**: media are files outside `deck.json`, at `<store>/media/<owner>/<med_id>.<ext>`. Bytes are written to
  `<med_id>.part` and renamed on commit, so a half upload never becomes a file; a refused or broken upload deletes its
  `.part` at once. A `<med_id>.json` beside the file holds the descriptor until a reply names it, since the user's file
  name is on no other record. The owner is the item's ticket, or the item itself when it has none. Rejected: base64 in
  the store, which is rewritten on every write and capped at 64 KiB.
- **L3**: a GET finds its file from the URL alone: owner `itm_[0-9a-f]{12}`, file
  `med_[0-9a-f]{12}\.(png|jpg|gif|webp|mp3|wav|m4a|ogg|mp4|txt)`, else 404. The path is matched still percent-encoded, so
  no request text but an exact owner id and file name reaches the disk. Every media route sits behind the deck secret and
  the Host check; the upload is a write, so it also takes the Origin check. Rejected: a store lookup per GET, the
  archive's fault.
- **L4**: clients send bytes, agents send paths the daemon copies, and both go through `ingest`, which sniffs the kind
  from the first bytes, never the name, and scans the name for a credential once. Rejected: bytes over MCP (context and
  the 256 KiB cap), and paths from clients (the user's own folders sit outside the agent roots).
- **L5**: one sweep, level-triggered, runs in the archive pass before a closed item leaves `deck.json`; a crash mid-sweep
  heals on the next pass. Rejected: deleting at the landing event, which is lost if the daemon is down.

## API

| Entry | Caller | In | Out | Failure answers |
| --- | --- | --- | --- | --- |
| `POST /api/media?item=<id>&name=<n>` | web, Rune | raw bytes; `Content-Length` required | 201 `{id,type,name,bytes,ms?,url}` | 400 bad item, name, empty or stopped; 401; 403 origin; 404 item; 409 closed, count, quota; 411; 413 size; 415 type; 422 credential. Each body is `{error}`, one plain sentence |
| `GET /media/<owner>/<med_id>.<ext>` | web, Rune | optional `Range` | 200 or 206, sniffed type, `nosniff`, `private, max-age=31536000, immutable` | 401; 404 removed or bad id; 416 bad range |
| `POST /reply` + `files=<ids>` | web, Rune | at most 4 ids, comma-separated, of this thread's owner; text optional when files are given | as today | 400 unknown id, wrong owner, or more than 4 |
| `deck_post` / `deck_reply` `files: [path]` | agents | at most 4 absolute paths | as today; descriptors stored | refusal naming the file index and the reason; nothing posted |
| `pilot wait`, `deck_wait`, `deck_read` | agents | – | per file one line: path, type, size, length; a text head | – |

The feature's slices fill the table in turn: S1 serves PNG and JPEG whole, with no `Range`; later slices add the other
kinds, the limits and quotas, `Range`, the agent paths and the sweep.

## Consequences

- `deck.json` grows by one descriptor per attachment, about 150 to 300 bytes, and the home view fetches no media.
- The media folder is a second thing a store copy must carry; the store bundle carries none (A12).
- An upload never sent leaves a file and its `.json` until the orphan sweep deletes them.
