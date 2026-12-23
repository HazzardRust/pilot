# deck-media: drop files into threads, see images, play audio and video, with limits and cleanup that scale

## Overview

- **What changes**: You can drop files on a thread's reply box in the web deck and the window app. Pictures show inline, and sound and video play with seek and volume. The checking agent attaches screenshots and short recordings instead of asking you to walk steps.
- **Why**: Walkthroughs cost you time. The archive showed that a store and an interface built carelessly make the deck slow, so limits, cleanup and speed are designed in from the start.
- **What you'll notice**: A file chip under the reply box, with a plain message when a file is refused. Players in threads. A Gate 2 with pictures. Nothing slower on the home view.
- **Can it be undone**: Mostly. Code reverts cleanly. Media deleted at a ticket's close is gone for good, which is why only what the Gate 2 shows is kept.

## 1. Problem

The user wants to drop files into a thread's reply box and to see images, audio and video in threads, in the web deck and in Rune. Agents, QA above all, should show a screenshot or a short recording instead of making the user walk steps. A big text file must never enter an agent's context whole. The user fears a repeat of the archive, which "scaled terribly" with a "horrific" API: "API DESIGN IS KEY TO ENSURING WE TAKE NO PERFORMANCE HITS". The user wants hard limits on length, size, count and lifetime, ticket ownership, cleanup at close, volume control, and every edge case's feedback written down (itm_10198b2678bb, 01:28Z). Two small same-surface jobs are merged in: a user thread's home card shows Close, and a card's Teach me sits last, in both clients.

## 2. Spec

Accepted by the pilot as the working spec (L6). `*a*` means the bar is an assumed decision in §6.

| # | Behaviour | Evidence | Bar |
| --- | --- | --- | --- |
| 1 | A file dropped on a thread's reply box, in the web deck or Rune, shows as a chip (name, size) before send, and on the sent reply. | `ingest` and `/reply` tests; a live drop in each client | ≤4 files per reply *a* (A2); 1 chip per file |
| 2 | A text file over 4 KB reaches an agent as absolute path, size and first 20 lines. A smaller one is inlined. *practitioner: log analyst: hand the path and the head, never the whole log* | `mediaLines` test: a 5 MB log through what `pilot wait` prints | printed block ≤1,500 chars per file; ≤2,000 per reply, today's clip (`deck/wait.mjs:53`) |
| 3 | An image shows inline and opens full size. Audio and video get a player with seek and volume in both clients, and no speed control (narrowed by the user at Gate 2, 2026-12-15: "get rid of the playback speed options we dont need them"). A `changed` event mid-play does not stop or restart playback. | Live in both clients: a 40 min audio sought to its middle with volume changed, a video played while another thread updates | 0 restarts across 3 `changed` events; no speed control in either client |
| 4 | An agent attaches by local path, `files: [abs path]` on `deck_post` and `deck_reply`. The daemon copies the file in through the same limits. Bytes never cross MCP. | `attachPaths` test; a real QA walkthrough with a screenshot, looked at | 1 screenshot on the walkthrough |
| 5 | Agent recordings are MP4 only, ≤30 s, ≤10 MB and ≤3 per ticket. One past any limit is refused, and the refusal names the limit. | `ingest` tests: one over each limit, one inside that plays | 4 refusals (length, size, count, type), each naming its number *a* (A2) |
| 6 | Media lives as files in `<store>/media/<owner>/`, never in `deck.json`. A message carries a small descriptor. The home view fetches no media, and a player loads nothing until it is opened. *practitioner: media-pipeline engineer: immutable ids, long cache, Range* | Store-size test; the network panel on home and on a thread | `deck.json` grows ≤300 bytes per attachment; 0 media requests on home; `preload="none"` on players |
| 7 | The deck does not slow down as media accumulates. *practitioner: performance engineer: measure on the real store copy* | `scripts/media-bench.mjs` on a copy of the real store, results in §3 | home and thread `/api/view` p50 with 500 media within 10% of 0 media; a media GET reads no store |
| 8 | A ticket owns its media. At close, media not shown on the ticket's Gate 2 thread is deleted. Kept media opens from the closing report and is deleted 90 days after close. An upload never sent is deleted after 24 h. | `sweepMedia` test: a fixture ticket with 4 files, 2 on its gate2; live, a closing report's media opens | 2 files remain, 2 gone; 0 files past 90 days *a* (A3, A4) |
| 9 | The media API is written down before it is built: routes, limits and failure answers, with each measured archive fault named and avoided. | §3 API table and archive table; ADR NNNN | 1 line per archive cause (4) |
| 10 | The walkthrough rule tells agents when a screenshot or recording replaces a step and when it does not. | Read: one rule in `skills/pilot-walkthrough/SKILL.md`; a run's walkthrough uses a screenshot where the rule says to | 1 rule location; ≥1 screenshot in the scratch run's walkthrough |
| 11 | A media URL needs the deck secret. It is served by sniffed type with `nosniff`, and the file is never found by joining request text onto a folder. | `mediaRoute` tests: no secret 401; `..` and a bad id 404; a `.png` that holds HTML refused at ingest | 0 paths built from request text |
| 12 | Kept media still opens from an archived item's read-only thread page. | Test: a kept file served after its item leaves `deck.json`; live, an archived Gate 2 | 1 picture shown on the archived page |
| 13 | A thread the user opened shows Close on its home card, in both clients, doing what Close does inside the thread. The chat never shows it. | Markup test: a user thread has it and a crew thread does not; a live press in each client | 1 Close on the user card, 0 on the crew card, in each client |
| 14 | On a home card, Teach me sits at the far right of the button row, as it does inside the thread, in both clients. | Layout test on the card's button order; a card and its thread side by side in each client | Teach me last on 1 card of each option-bearing kind, in each client |
| 15 | Every edge case in §2a gives the feedback its row names, where it names it. | §2a's evidence column | 21 of 21 rows |
| 16 | *added (user, itm_0a524df47bdb, 2026-12-15)* A video has a bigger-view button: it opens above the page with the page dimmed, not true full screen, in both clients. It goes on from where it was, and closes back to its place. | Live in each client: a playing video opened and closed | 1 press opens; Escape, the dimmed page and a Close button each close it; 0 restarts |
| 17 | *added (same)* A click on a picture opens it in front of everything with the page dimmed, in both clients, never in a new tab. | Live in each client; web markup test | 0 new tabs; the same three ways to close |
| 18 | *added (same)* Every picture, audio and video has a download symbol that saves the file under its own name in the user's Downloads folder, in both clients. | Web markup test; Rune test on the saved name; a live press in each client | 1 press, 1 file; an existing file is never overwritten |
| 19 | *added (same)* The Rune window runs with no console window on Windows, and its log goes to a file. | The built exe's subsystem read; a log line found in the file; `--snap` and `--tree` still work | 0 console windows; the log stays under 1 MB |
| 20 | *added (same)* A walkthrough thread shows its steps once, at the top: no second list after the messages, in either client. | Test per client; a look at both pages | 0 step lists after the messages |
| 21 | *added (user, itm_0a524df47bdb, 2026-12-16)* A file that will not load keeps the box its player or picture had, with the message inside it, so nothing below moves, in both clients. | Live in each client: the box measured before and after rec-ok.mp4 fails | 0 px shift of what follows it |

*Cannot mean here*: the deck cannot judge whether a screenshot shows the right thing (QA's cold read and the user judge that). A recording of the Rune window is not possible with the tools here: only web pages record (A7). Rune gets screenshots from `--snap`.

## 2a. Edge cases (spec 15): what the user or agent sees

The chip sits under the reply box. A refused chip turns red with the reason and a Remove control, and the other chips still send.

| # | Case | What they see, and where | Next step for them | Slice |
| --- | --- | --- | --- | --- |
| E1 | Unsupported type dropped | Red chip: "<name> can't be attached. Allowed: PNG, JPEG, GIF, WebP, MP3, WAV, M4A, OGG, MP4, text." (415) | Remove it, or paste its path as text | S2, S1, S6 |
| E2 | File over a size limit | Red chip: "<name> is 62 MB. Audio can be at most 50 MB." (413) | Trim it, or send the path | S2 |
| E3 | Fifth file on one reply | Not uploaded. The note under the box reads "A reply takes at most 4 files." The server also refuses a fifth id (400). | Send, then attach it to the next reply | S1, S6 |
| E4 | Empty file | Red chip: "<name> is empty." (400) | Remove it | S2 |
| E5 | Folder dropped | Red chip: "Folders can't be attached; drop the files inside." | Drop the files | S1, S6 |
| E6 | Drop while a send is in flight | The chip waits under the emptied box for the next reply. Send shows "Uploading 1 of 2…" and stays off until uploads end. | Wait, then send | S1, S6 |
| E7 | Upload fails halfway, or the deck restarts mid-upload | Red chip: "Upload of <name> stopped." with Retry. The half-written `.part` never becomes a file and is deleted at the next start. | Retry | S1, S6, S8 |
| E8 | Ticket quota full (200 MB) or the media folder full (2 GB) | Red chip: "This ticket already holds 200 MB of media; it frees when the ticket closes." or "The deck's media folder is full (2 GB); kept media frees 90 days after its ticket closes." (409) | Send the path instead | S2 |
| E9 | Media deleted by cleanup, opened from an old thread | A quiet box in its place: "<name> (<size>) was removed when its ticket closed." No broken icon. | None needed | S5, S6, S7 |
| E10 | Corrupt or mislabelled file | A `.png` that is not PNG: red chip "<name> is not a PNG: its contents are not a kind the deck shows." (415). A file that passes the sniff but fails to decode shows "<name> could not be shown." with Open in browser. | Remove it, or open it raw | S2, S5, S6 |
| E11 | Very long audio (hours) | It plays. The seek bar drags, arrows step ±5 s and PageUp/PageDown ±60 s, time shows h:mm:ss, nothing loads until play. | None needed | S5, S7 |
| E12 | Two clients attaching at once | Each upload gets its own id. Count and quota are checked in one place on the daemon's single thread at commit, so the one that crosses a limit is refused (E8 text). | As E8 | S2 |
| E13 | Agent path that does not exist, or outside the allowed folders | `deck_post` is refused whole and nothing is posted: "files[0]: <path> does not exist." or "files[0]: only files under this run's worktrees or your scratchpad can be attached." | Fix the path and post again | S3 |
| E14 | A text file holding something that looks like a credential | Red chip, or the agent's refusal: "<name> looks like it holds a credential, so it was not attached." (422) | Remove the secret | S2 |
| E15 | Attaching on a closed thread | Red chip: "This thread is closed. Reopen it to attach." (409) | Reopen | S1 |
| E16 | Agent recording too long, or a fourth on a ticket | "recording is 42 s; at most 30 s." or "this ticket already has 3 recordings." (409) | Re-record shorter, or replace one | S2 |
| E17 | Files with no text | Sent as a reply. Text is optional when a file is attached. | – | S1 |
| E18 | Same file dropped twice | Second chip refused in the client: "<name> is already attached." | – | S1, S6 |
| E19 | Tab closed or app quit mid-upload | Nothing is shown. The orphan is deleted after 24 h. | – | S8 |
| E20 | A file the window app holds open when cleanup runs | Cleanup skips it and deletes it on the next pass. The thread shows E9 once it is gone. | – | S8 |
| E21 | Close pressed on a user card while that thread has an unsent reply (spec 13) | The card's inline confirm also says "Your unsent reply will be dropped." The chat shows no Close. | Cancel, or confirm | S11 |

## 3. Findings

- **Store**: `deck.json` is one file, rewritten whole and backed up on every write (`deck/store-core.mjs:321-334`). Each field is capped at 64 KiB (`:62`), a form at 64 KiB and JSON at 256 KiB (`deck/server-wait.mjs:41,181,209`). Paths are stored as `@<root>/<rel>` (`store-codec.mjs:16-33`). So media bytes cannot sit in the store or ride `/reply`.
- **Serving**: there is no streaming, Range, MIME table or CSP anywhere in the daemon. The only file serving is an allowlist read whole (`server-wait.mjs:59-67`). Every route but `/open`, health and UI assets needs the secret, as a cookie or Bearer (`server-routes.mjs:82,110`). A Host check guards against DNS rebinding (`server-wait.mjs:255-275`).
- **Facade bar**: deck `.mjs` files stop at 800 lines (`deck/test/facades.test.mjs:19`). `server-wait` is at 799, `server-tools` 796, `server-routes` 795, `store-items` 792. New logic goes in new modules, with 1-2 call lines added. One-line route modules already exist (`stepRoute`, `exitRoute`, `server-routes.mjs:579-580`).
- **Messages**: a reply is `{from, text, repliedAt, seq}` (`store-items.mjs:345`), written in one `writeToThread` (`:281`). `addReply` and `addPilotMessage` take text only.
- **Web**: markdown escapes first and renders no image (`deck/ui/markdown.mjs:458,115`). `/reply` posts urlencoded (`ui/js/inplace.mjs:59-111`). On every `changed` event the page refetches and swaps whole regions (`ui/js/live.mjs:329-354`), which would kill a playing `<video>`, hence spec 3's last clause. A user card already draws Close (`ui/render-parts.mjs:567`). Spec 13's web half needs a pin and a live look, not a build.
- **Rune** (rev 7cba77c): `ImageCache::load(bytes)` (`rune-image/src/lib.rs:243`), `El::on_drop_files` (`el/drop.rs:63`), `rune_media::Player::request(url).header(..)` with `seek`, `set_volume`, `set_rate` (`rune-media/src/video/mod.rs:216-379`, Media Foundation on Windows). There is no slider widget, so seek and volume are built on `on_drag` + `on_step`. The deck draws no image (`deck/rune/src/theme.rs:477`). `live.rs:199-208` refetches the whole View on every change. `regions/queue.rs` ignores the view's `closable` (`view/queue.mjs:53`), so Rune's user card has no Close (spec 13).
- **Card buttons**: inside a thread Teach me is drawn last (`ui/render-parts.mjs:364`, `view/reply.mjs:33`). On a card, `renderCardAnswers` hands `renderer.choices` the Reply link as an extra (`ui/render-cards.mjs:274`), which lands after Teach me (spec 14).
- **Agents**: `pilot wait` prints `REPLY <id> "<title>"\n<text>` clipped to 2,000 chars (`deck/wait.mjs:53,128`). `deck_read` returns items whole (`read.mjs:39-67`). `tools.mjs:140-243` declares `deck_post` and `deck_reply` with no file field.
- **Lifecycle**: `archiveOld` (`store-archive.mjs:141`) runs at daemon start and daily (`daemon.mjs:277-286`). It moves items closed over a day ago into month files and deletes nothing on disk. The closing report is filled by `postFilled` (`closing-report.mjs:261`).
- **Recording**: chrome-devtools-mcp 1.9.0 ships `screencast_start/stop` behind `--experimentalScreencast` and needs ffmpeg (`build/src/tools/screencast.js`). ffmpeg is not installed here. Rune screenshots come from `--snap` (`deck/look.mjs:21`).
- **Walkthrough rule**: `skills/pilot-walkthrough/SKILL.md` § What is a step. QA's prompt pin has about 0-25 tokens of headroom (`scripts/test/qa-preview.test.mjs:52`), so the rule goes in the skill.
- **Frame rate and overscroll** (analyst, itm_10198b2678bb): spec 3's fix keeps media nodes across a region swap. It does not change the swap itself, so it does not cover either. Both stay with the analyst.

**API surface** (callers: web page, Rune, agents through MCP and `pilot wait`):

| Entry | Caller | In | Out | Failure answers |
| --- | --- | --- | --- | --- |
| `POST /api/media?item=<id>&name=<n>` | web, Rune | raw bytes; `Content-Length` required | 201 `{id,type,name,bytes,ms?}` | 400 bad item, name or empty; 401; 403 origin; 404 item; 409 closed, count, quota; 411; 413 size; 415 type; 422 credential. Each body is one plain sentence (§2a) |
| `GET /media/<owner>/<med_id>.<ext>` | web, Rune | optional `Range` | 200 or 206, sniffed type, `nosniff`, `private, max-age=31536000, immutable` | 401; 404 removed or bad id; 416 bad range |
| `POST /reply` + `files=<ids>` | web, Rune | ≤4 ids of this thread's owner | as today | 400 unknown id, wrong owner, or more than 4 |
| `deck_post` / `deck_reply` `files: [path]` | agents | ≤4 absolute paths | as today; descriptors stored | refusal naming the file index and the reason (E13, E16); nothing posted |
| `pilot wait`, `deck_wait`, `deck_read` | agents | – | per file one line: path, type, size, length; a text head (spec 2) | – |

**Archive faults and how this avoids them** (logbook, analyst on itm_10198b2678bb):

| Archive cause (measured) | Here |
| --- | --- |
| A credential scan over every string of 34,307 rows on each read (~85% of 3.4 s) | Scanned once, at ingest (names, text files). Nothing is scanned on read |
| The whole 17 MB View refetched on every change | Bytes are never in a view. A descriptor is ≤300 bytes, and media GETs are cached immutable, so a swap re-requests nothing |
| One worker builds every row to find one | A GET finds its file from the URL alone, with no store read and no worker |
| A detail page builds all rows to find one | Same. Cleanup reads a small `kept.json` per owner, never the month archives |

**Measurement** (spec 7), by `node scripts/media-bench.mjs --store <deck dir> --media 0|500 --runs 30`, 2026-12-15. The bench copies the user's store (440 items; `deck.json` 4.7 MB compact) into a temp folder, puts 0 or 500 generated 64 KiB PNGs on the 10 threads with the most replies (50 on each, 4 per reply, descriptors in the replies), and times `GET /api/view` home, the busiest thread, and `GET /media/..` on a scratch deck on its own port, 30 runs after 3 warm-ups.

| Pair | Media | home p50 / p90 ms | thread p50 / p90 ms | media-get p50 ms | `deck.json` bytes |
| --- | --- | --- | --- | --- | --- |
| 1 | 0 | 120.1 / 148.8 | 162.4 / 229.4 | n/a | 4,707,404 |
| 1 | 500 | 68.3 / 79.1 | 105.0 / 118.4 | 4.5 | 4,789,171 |
| 2 | 500 | 75.9 / 83.9 | 108.6 / 116.9 | 4.1 | 4,789,171 |
| 2 | 0 | 74.4 / 83.5 | 98.9 / 109.9 | n/a | 4,707,404 |
| 3 | 0 | 84.8 / 90.4 | 109.8 / 130.5 | n/a | 4,707,404 |
| 3 | 500 | 329.1 / 388.2 | 108.6 / 116.1 | 4.8 | 4,789,171 |
| 4 | 500 | 68.2 / 76.2 | 91.4 / 100.1 | not kept | 4,789,171 |
| 4 | 0 | 67.4 / 74.2 | 128.2 / 155.2 | n/a | 4,707,404 |
| 5 | 500 | 103.5 / 153.5 | 139.0 / 158.8 | not kept | 4,789,171 |
| 5 | 0 | 187.2 / 273.9 | 231.0 / 317.5 | n/a | 4,707,404 |
| 6 | 0 | 67.4 / 75.6 | 95.2 / 102.9 | n/a | 4,710,239 |
| 6 | 500 | 64.7 / 70.1 | 97.1 / 102.0 | 3.7 | 4,792,006 |

- **Store**: 500 media add 81,767 bytes to `deck.json` (81,767 again in pair 6), 164 per media, under the 300-byte budget. The files sit on disk (32 MB), not in the store.
- **Bar** (home and thread p50 with 500 within 10% of 0): pair 1, the two runs the slice names, meets it: home 68.3 against 120.1 ms, thread 105.0 against 162.4 ms. Pair 6, run last with the bench as it ships, also meets it: home 64.7 against 67.4 ms, thread 97.1 against 95.2 ms (+2.0%). Of six pairs, five meet it on both routes. Pair 3 does not: home 329.1 against 84.8 ms, thread met (108.6 against 109.8).
- **Noise**: the machine was shared with other builds, and the 0 runs swing as much as the 500 runs (home 67 to 187 ms, thread 99 to 231 ms), so the numbers show no slowdown from media but cannot resolve a difference under about 10%. Pair 3's home run was not reproduced by the other five runs with 500 media (68.3, 75.9, 68.2, 103.5 and 64.7 ms), which stand beside its 84.8 ms baseline; its cause was not isolated. The least p50 of each side agrees: home 68.2 with 500 against 67.4 with 0 (+1.2%), thread 91.4 against 98.9 ms (−7.6%).
- **Media GET**: 3.7 to 4.8 ms over the four pairs that kept it, for a 64 KiB file, found from the URL alone, with no store read.
- **Misses**: Rune's frame time with many players on screen, which QA looks at live.

**Seams** (deepening pass):

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Media store | `ingest(owner, source, by)`, `openMedia(owner, file)`, `descriptorsFor(owner, ids)` in `deck/media-store.mjs` | sniffing, limits, `.part` commit, quota, MP4 length, layout on disk | local-substitutable (temp dir in tests) |
| Media sweep | `sweepMedia(items, now)` in `deck/media-sweep.mjs` | kept set, `kept.json`, 90 days, orphans, `.part`, locked files | local-substitutable |
| Media route | `mediaRoute(request, response, pathname, query)`, `filesOfForm(form, item)` in `deck/media-route.mjs` | upload streaming, Range, headers, refusal texts to HTTP codes | in-process |
| Agent attach | `attachPaths(paths, ctx)` in `deck/media-attach.mjs` | allowed roots, realpath, secret-name refusal | local-substitutable |
| Agent lines | `mediaLines(files)` in `deck/media-lines.mjs` | text head, inline cap, the 1,500 cap | in-process |
| Web media | `renderFiles(files)` in `deck/ui/render-media.mjs`; `keepMedia(old, next)` and `dropFiles(form)` in `deck/ui/js/media.mjs` | players, error and removed states, node keeping, chips | in-process |
| Rune media | `media_el(file, &mut MediaCache) -> El`, `drop_files(paths, &mut ReplyState)` in `deck/rune/src/regions/media.rs` | image and player cache by id, controls, upload | true external (Media Foundation), behind a cache by id |

Deletion test: every seam is new. None of the existing modules is shallow enough to fold, since each is near its line bar for being deep, so there are no fold slices. Removing `media-store` would spread the limits across the route, the agent path and the sweep. Removing `media-lines` would put a file read into `wait.mjs` and `read.mjs` twice.

## 4. Ubiquitous language

- **Media**: a file attached to a thread, stored under `<store>/media/<owner>/`.
- **Owner**: the ticket a media file belongs to, or the item itself when the item has no ticket.
- **Descriptor**: `{id, type, name, bytes, ms?}` on a message or item, the only trace of media in `deck.json`.
- **Kept media**: media shown on the owner's Gate 2 thread, kept 90 days past close.
- **Recording**: an MP4 an agent attaches, under the recording limits.
- **Chip**: the reply box's row for one file: name, size, state, and Remove or Retry.

## 5. Locked decisions

- **L1** Grill depth: Forks, the user's second press on itm_697a1e85fc7c. Overridden: Every was recommended because the ticket sets an API and a deletion rule that removes files for good.
- **L2** Media are files outside `deck.json`, in `<store>/media/<owner>/<med_id>.<ext>` with a `.part` renamed on commit. Rejected: base64 in the store, which is rewritten on every write (`store-core.mjs:321`) and capped at 64 KiB.
- **L3** A GET finds its file from the URL alone: owner `itm_[0-9a-f]{12}`, file `med_[0-9a-f]{12}\.(png|jpg|gif|webp|mp3|wav|m4a|ogg|mp4|txt)`, else 404. Rejected: a store lookup per GET, the archive's fault.
- **L4** Clients send bytes, and agents send paths the daemon copies. Both go through one `ingest`. Rejected: bytes over MCP (context and the 256 KiB cap), and paths from clients (the user's own folders sit outside the agent roots).
- **L5** One sweep, level-triggered, run in the archive pass before a closed item leaves `deck.json`. A crash mid-sweep heals on the next pass. Rejected: deleting at the landing event, which is lost if the daemon is down.
- **L6** The proposed spec is the working spec, lines 3, 11 and 12 included (the pilot, from the grilling), with lines 13 and 14 merged in from itm_10198b2678bb (the card's Close and Teach me) and line 15 from the user's edge-case ask.
- **L7** The run's ADR is `docs/adr/NNNN-deck-media.md` (ADR NNNN), and the landing numbers it.

## 6. Assumed decisions

- **A1** The descriptor is inline on the message or item. Cost: about 150 bytes per attachment in `deck.json`. Rejected: a media registry in the store, which needs a lookup per render.
  Verdict: stands
- **A2** Limits: image ≤5 MB, audio ≤50 MB, text ≤5 MB, user video ≤50 MB, agent recording MP4 ≤30 s, ≤10 MB and ≤3 per ticket, ≤4 files per reply, ≤200 MB per ticket, ≤2 GB for the whole folder. Cost: a long screen capture must be cut. Rejected: no folder cap.
  Verdict: stands — the numbers are the pilot's guess, shown plainly at Gate 1
- **A3** Kept means shown on the ticket's Gate 2 thread, in its body or a reply. The closing report lists the same files. Everything else of the owner goes at close. An item with no ticket keeps nothing at its close. Rejected: the agent tags each file "keep", which is one more thing to forget.
  Verdict: stands
- **A4** Kept media is deleted 90 days after close (the pilot's question itm_19fb2d77ccd9). Rejected: forever until the folder cap evicts.
  Verdict: stands — assumed: 90 days after close, itm_19fb2d77ccd9 open
- **A5** An agent may attach only from this run's worktrees (`git worktree list` of the posting repo) and a Claude scratchpad under the OS temp folder. A name like `.env*`, `*.pem`, `*.key`, `id_*`, `deck.secret` or `credentials*` is refused (the pilot's question itm_9844a3eb0a8b).
  Verdict: stands — assumed: run folders only, itm_9844a3eb0a8b open
- **A6** QA runs on a scratch deck seeded from a store copy plus 500 generated media, with Rune built from the feature branch (the pilot's question itm_669342ff51e8).
  Verdict: stands — assumed: scratch deck plus Rune build, itm_669342ff51e8 open
- **A7** Recordings come from chrome-devtools-mcp's screencast with `--experimentalScreencast`, after the user installs ffmpeg, and are of web pages only. Without ffmpeg, screenshots only (question itm_6a8816cb8c6c).
  Verdict: stands — assumed: web pages only via screencast and ffmpeg, itm_6a8816cb8c6c open
- **A8** A text file is inlined whole for an agent up to 4 KB. Above that it gets the path, size and first 20 lines, up to 1,500 chars, read from disk when delivered, never stored.
  Verdict: stands
- **A9** Every text file is scanned for credentials once, at ingest, and refused on a match (E14). Cost: one scan of up to 5 MB per drop.
  Verdict: stands
- **A10** Rune fetches media over loopback HTTP with the Bearer: images as bytes, and a clip on its first Play whole to a window-owned temp file it then plays, deleted when the clip is dropped or the window closes (S7; Rune's `Player::request(..).header` fails on Windows), both cached by media id. Rejected: a file path in the view, which breaks ADR 0206's one-view-over-loopback rule.
  Verdict: stands
- **A11** The web player uses native controls with their speed entry turned off (`controlslist="noplaybackrate"`); the speed chips first built here were removed at Gate 2 when the user dropped speed from spec 3. Each player takes a line of its own and a video holds a 16:9 box, so a player does not move when it starts. `preload="none"`, and images use `loading="lazy"`.
  Verdict: stands
- **A12** A store bundle export (ADR 0230) carries no media. Moving machines loses kept media. That is a ticket, not this run.
  Verdict: stands
- **A13** The failure answers are the HTTP codes and plain sentences in §2a and §3's API table. A refusal names the file and its number, never a path on the daemon's side.
  Verdict: stands
- **A14** A user video is held to size only (≤50 MB). Length and count limits apply to agent recordings, because the user asked for limits on what agents make.
  Verdict: stands
- **A15** (added) The web download is a link with `download`, so the browser saves to the folder the user set there, Downloads by default. Rune saves to the user's Downloads folder itself. A taken name gets ` (1)`.
- **A16** (added) Rune's log is `rune.log` in the deck's own folder (`PILOT_DECK_DIR`, else `~/.claude/pilot`), started afresh once past 1 MB.
- **A17** (added) Spec 20: QA's walkthrough already carries its steps in its overview and replies, so Rune draws no list for it and the web page keeps its closed `All N steps` fold under the overview. Any other author's walkthrough keeps its one list, moved in Rune from after the messages to under the overview, as on the web page.
- red team: S1 and S3 both edit `store-items.mjs` (792 of 800). S1 adds `files` to `addReply` (about 3 lines), and S3 adds it to `addPilotMessage` and `postItem` through the detail fields (about 3 more). S3 comes after S1, and both stay under 800 or move the push into `media-store`'s `withFiles`.
- red team: `server-wait.mjs` is at 799, so no slice touches it. The upload reads its own stream in `media-route.mjs`, not `readJsonBody`.
- red team: the web swap at `live.mjs:329` skips a region that holds focus. A player's controls take focus, and the old rule would freeze the whole thread region while a video plays. S5's `keepMedia` swaps the region and moves the live nodes in, so updates still arrive.
- red team: Rune's view refetch rebuilds every region per change. A `Player` made in the draw would restart each time, so S7 keeps players in `MediaCache` keyed by media id, never in the view.

## 7. Out of scope

Thumbnails and posters; transcoding; recording the Rune window; media in the store bundle (A12); pasting from the clipboard (a ticket); editing or deleting a sent attachment; images in markdown bodies (`![](..)`). Media is shown from descriptors only. The frame rate and overscroll glitch stay with the analyst.

## 8. Slices

Width 5; longest stem 4

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | A picture dropped on the web reply box shows on the sent reply | 1, 6, 15 | `deck/media-store.mjs` (new), `deck/media-route.mjs` (new), `deck/server-routes.mjs` (2 lines), `deck/store-items.mjs` (`addReply`), `deck/ui/render-media.mjs` (new), `deck/ui/render-parts.mjs` (1 call), `deck/ui/js/media.mjs` (new), `deck/ui/js/inplace.mjs`, `deck/ui/deck.css`, `docs/adr/NNNN-deck-media.md` (new), tests | – | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S1](slices/S1.md) |
| S2 | Every kind, limit and refusal the deck answers | 2, 5, 11, 15 | `deck/media-store.mjs`, `deck/media-limits.mjs` (new), `deck/test/media-limits.test.mjs` (new) | S1 (`ingest`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S2](slices/S2.md) |
| S3 | An agent attaches a file by its path | 4, 15 | `deck/media-attach.mjs` (new), `deck/tools.mjs`, `deck/server-tools.mjs` (2 lines), `deck/items.mjs`, `deck/store-items.mjs` (`addPilotMessage`, `postItem`), tests | S1 (`store-items.mjs`), S2 (`ingest` refusals) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S3](slices/S3.md) |
| S4 | An agent is handed a path and a head, never a whole file | 2 | `deck/media-lines.mjs` (new), `deck/wait.mjs`, `deck/read.mjs`, `deck/server-tools.mjs` (`deck_wait` line), tests | S1 (descriptor), S3 (`server-tools.mjs`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S4](slices/S4.md) |
| S5 | Web players that keep playing through updates | 3, 15 | `deck/media-route.mjs` (Range), `deck/ui/render-media.mjs`, `deck/ui/js/media.mjs`, `deck/ui/js/live.mjs`, `deck/ui/deck.css`, tests | S1 (`media-route.mjs`, `render-media.mjs`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S5](slices/S5.md) |
| S6 | Rune shows pictures and takes dropped files | 1, 3, 15 | `deck/view/thread.mjs`, `deck/view/chat.mjs`, `deck/rune/src/regions/media.rs` (new), `deck/rune/src/regions/reply.rs`, `deck/rune/src/regions/thread.rs`, `deck/rune/src/client.rs`, `deck/rune/src/act.rs`, tests | S1 (`/api/media`, `files=`) | `pilot:rust-reviewer`, `pilot:security-reviewer` | [S6](slices/S6.md) |
| S7 | Rune players with seek and volume (speed, built here, removed at Gate 2) | 3, 15 | `deck/rune/src/regions/media.rs`, `deck/rune/tests/media.rs` (new) | S6 (`media.rs`), S5 (Range) | `pilot:rust-reviewer` | [S7](slices/S7.md) |
| S8 | Cleanup at ticket close keeps only what the Gate 2 shows | 8, 12, 15 | `deck/media-sweep.mjs` (new), `deck/store-archive.mjs` (1 call), `deck/closing-report.mjs`, `deck/test/media-sweep.test.mjs` (new) | S1 (`media-store.mjs` layout) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S8](slices/S8.md) |
| S9 | A measured proof the deck does not slow with 500 media | 6, 7 | `scripts/media-bench.mjs` (new), `scripts/test/media-bench.test.mjs` (new), `docs/design/deck-media/architecture.md` §3 Measurement | S6 (`view/thread.mjs` files) | `pilot:typescript-reviewer` | [S9](slices/S9.md) |
| S10 | The walkthrough rule says when a picture replaces a step | 10, 5 | `skills/pilot-walkthrough/SKILL.md`, `.mcp.json`, `scripts/test/walkthrough-media.test.mjs` (new) | S3 (`files` on `deck_post`) | `pilot:typescript-reviewer`, `pilot:security-reviewer` | [S10](slices/S10.md) |
| S11 | A home card closes a user thread and keeps Teach me last, in both clients | 13, 14, 15 | `deck/rune/src/regions/queue.rs`, `deck/ui/render-cards.mjs`, `deck/test/card-buttons.test.mjs` (new), `deck/rune/tests/queue_card.rs` (new) | S1 (`render-parts.mjs`, if the order lives in `renderChoices`) | `pilot:rust-reviewer`, `pilot:typescript-reviewer` | [S11](slices/S11.md) |
| S16 | Web: a picture or video opens in front of the page, downloads, and keeps its box when it will not load | 16, 17, 18, 21 | `deck/ui/render-media.mjs`, `deck/ui/js/media.mjs`, `deck/ui/deck.css`, `deck/ui/js/live.mjs` (call lines), tests | S15 | `pilot:typescript-reviewer` | [S16](slices/S16.md) |
| S17 | Rune: a picture or video opens in front of the window | 16, 17 | `deck/rune/src/regions/media.rs`, `deck/rune/src/regions/viewer.rs` (new), `deck/rune/src/layout.rs`, `deck/rune/src/app.rs`, tests | S15 | `pilot:rust-reviewer` | [S17](slices/S17.md) |
| S18 | Rune: a file downloads, and one that will not load keeps its box | 18, 21 | `deck/rune/src/regions/media.rs`, `deck/rune/src/download.rs` (new), tests | S17 | `pilot:rust-reviewer` | [S18](slices/S18.md) |
| S19 | Rune runs with no console window and logs to a file | 19 | `deck/rune/src/main.rs`, `deck/rune/src/log.rs` (new), `deck/rune/Cargo.toml`, tests | S15 | `pilot:rust-reviewer` | [S19](slices/S19.md) |
| S20 | A walkthrough thread shows its steps once, at the top | 20 | `deck/view/thread.mjs`, `deck/rune/src/regions/thread.rs`, tests | S15 | `pilot:rust-reviewer`, `pilot:typescript-reviewer` | [S20](slices/S20.md) |

S1 is the walking skeleton. A dropped PNG goes through the upload route, `ingest`, the `.part` commit, `/reply` with `files`, the descriptor in `deck.json`, and the GET route, and shows as an `<img>` on the thread page. Every layer is crossed once.

- red team: S4 and S3 both touch `server-tools.mjs` (796). S4 comes after S3 and each adds at most 2 call lines.
- red team: S5 and S6 both need the descriptor's `url`. S1 fixes it in `renderFiles`'s input, and S6's view copies it, so no second shape is invented.
- red team: S9 needs the files in Rune's view (S6) to measure the thread view honestly. Measuring before S6 would measure a view without descriptors.

## 9. Acceptance evidence

On the scratch deck (A6), in the web deck and the Rune window from `feat/deck-media`:
1. Drop a PNG, an MP3 and a ZIP on a reply. Two chips settle as attached (a neutral chip), and the ZIP's chip is red, naming the allowed kinds. Send: the picture shows and the audio has a player (spec 1, 14).
2. Drop a 5 MB log. The agent's received message shows a path, a size and 20 lines (spec 2).
3. Play a 40-minute audio, seek to the middle, change volume while another thread updates. It keeps playing (spec 3).
4. QA's walkthrough opens with a screenshot, and, with ffmpeg, a recording under 30 s (spec 4, 5, 10).
5. The network panel on home shows no media request (spec 6), and §3's Measurement holds the 0 against 500 numbers (spec 7).
6. Close the fixture ticket. Its Gate 2's pictures open from the closing report and its other media are gone (spec 8, 12).
7. Press Close on a user thread's card in Rune, and see Teach me last on a question card in both clients (spec 13, 14).

## 10. Status table

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1, 6, 15 |
| S2 | planned | – | – | – | S1 | 2, 5, 11, 15 |
| S3 | planned | – | – | – | S1, S2 | 4, 15 |
| S4 | planned | – | – | – | S1, S3 | 2 |
| S5 | planned | – | – | – | S1 | 3, 15 |
| S6 | planned | – | – | – | S1 | 1, 3, 15 |
| S7 | planned | – | – | – | S6, S5 | 3, 15 |
| S8 | planned | – | – | – | S1 | 8, 12, 15 |
| S9 | planned | – | – | – | S6 | 6, 7 |
| S10 | planned | – | – | – | S3 | 10, 5 |
| S11 | planned | – | – | – | S1 | 13, 14, 15 |
| S16 | planned | – | – | – | S15 | 16, 17, 18, 21 |
| S17 | planned | – | – | – | S15 | 16, 17 |
| S18 | planned | – | – | – | S17 | 18, 21 |
| S19 | planned | – | – | – | S15 | 19 |
| S20 | planned | – | – | – | S15 | 20 |
| feature | planned | feat/deck-media | – | – | S1-S11 | 1-15 |
