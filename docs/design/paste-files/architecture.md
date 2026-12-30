# paste-files: Ctrl+V in the reply box takes pictures and files, and the deck takes any file format

## Overview

- **What changes**: Ctrl+V in a reply box attaches a copied picture or copied files, in the browser deck and in the Rune window. The deck also takes other formats, such as PDF, ZIP and Word, up to 50 MB each.
- **Why**: Files could only be dropped, and most formats were refused. A big paste could also flood the memory of the agent reading it.
- **What you'll notice**: A chip under the box for each pasted file. A long pasted text becomes a text file. A new format is offered as a download, and the deck never opens or runs it.
- **Can it be undone**: Yes, a two-way door. A revert brings back the old refusals. Files of the new formats already attached would then show as a name only. It affects everyone who replies on the deck.

## 1. Problem

The user, on itm_c14dd90ed678: "if i press ctrl V in the box, it should be able to accept files including images. we will want to know how to handle them, because a file that is too big could just bloat the context of whatever", and "wait add the other ones", "other file formats". Files can be dropped since deck-media landed (cf8ba780), which left pasting out and refuses every format but pictures, audio, MP4 and text.

## 2. Spec

The ticket's six lines, sharpened. *a* marks a bar that rests on §6.

1. Ctrl+V attaches a copied picture or copied files in every web reply box (thread, card, chat), in Rune's reply box and in Rune's chat. Evidence: live on each of the 3, one copied screenshot and 2 files copied in Explorer show as 3 chips, then 3 files on the sent reply.
2. A pasted file takes the drop's own path: at most 4 per reply, the same red sentence, the same line to the agent. Evidence: a test that 1 file dropped and pasted gives equal uploads and chips; live, 1 file over its limit pasted shows the red sentence.
3. Pasted text over 4,096 bytes becomes a text file on the reply; 4,096 or less pastes as today. Evidence: a test at 4,096 and at 4,097 in each client; live, a long log pasted, and `pilot wait` prints its path, size and at most 20 lines in 1,500 characters. practitioner: a log analyst, who hands over the path and the head.
4. The deck takes a file of any other format up to 50 MB *a* (A1, A2). Evidence: 1 PDF, 1 ZIP, 1 DOCX and 1 EXE attached in each client and downloaded, each with an equal sha256, the outside check.
5. An agent gets 1 line for such a file, with its location, name, type and size, and 0 bytes of its contents. Evidence: a test on what `pilot wait` prints for a PDF and a ZIP of 50 MB.
6. The deck never opens, unpacks or runs an attached file. A new format is always a download; an HTML, SVG or script file is only ever its source as plain text, with a download beside it *a* (A4). practitioner: a web security engineer, who reads the answer's headers. Evidence: a test on the headers of 4 files: HTML, SVG, PDF and EXE.
7. A file over 50 MB is refused in both windows before it is read or sent. Evidence: a test that a 51 MB file makes 0 uploads in each client. *Added: Rune reads a dropped file whole into memory today (`media.rs` `upload`), which any format would let grow without bound.*
8. From a reply box, the first Tab reaches the send buttons with files attached as without, also while a file uploads; Remove comes after them. The button that sends a typed reply says "Send". Evidence: a test of the label; a test of the page's order; in a real browser, Tab and Enter from the box of a thread, a card and the chat with one file attached stop at the same buttons as with none, and the reply carries the file. *Added, source: user, itm_2d0e15695904.*

*Cannot mean here*: the deck cannot look inside a PDF or ZIP for a password; it scans file names and text files only (A8).

### 2.1 Edge cases

| # | Spec | Category | Case | Where it shows | What it says | What they can do next | Slice | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E1 | 1 | unsupported input | Copied cells: text and a picture together | the web reply box | the text, no chip | screenshot the cells for a picture | S1 | test |
| E2 | 1 | unsupported input | The same copy pasted in Rune | Rune's reply box | the text, no chip | screenshot the cells for a picture | S3 | test |
| E3 | 1 | unsupported input | A copied folder pasted | a red chip | "Folders can't be attached; drop the files inside." | paste the files inside | S3 | look |
| E4 | 2 | at and past a limit | A fifth file pasted | the note under the box | "A reply takes at most 4 files." | send, then paste it again | S1 | test |
| E5 | 2 | repeated | The same copied file pasted twice | a red chip | "<name> is already attached." | remove the red chip | S1 | test |
| E6 | 2 | repeated | Two screenshots pasted in a row | two chips | `pasted-image-1.png`, `pasted-image-2.png` | nothing to do | S1 | test |
| E7 | 2 | interrupted mid-action | The deck stops while a pasted picture uploads in Rune | a red chip | "Upload of pasted-image-1.png stopped." with Retry | press Retry; the picture is still held | S3 | test |
| E8 | 3 | at and past a limit | 4,096 bytes of text, then 4,097 | the box, then a chip | the text; then `pasted-text-1.txt` | remove the chip to drop it | S1 | test |
| E9 | 3 | at and past a limit | Text over 5 MB pasted | a red chip | "pasted-text-1.txt is 6 MB. Text files can be at most 5 MB." | save it as a file and send its path | S1 | test |
| E10 | 3 | unsupported input | A long pasted text holding a password | a red chip | "pasted-text-1.txt looks like it holds a credential, so it was not attached." | take the secret out and paste again | S1 | look |
| E11 | 1, 3 | empty | Ctrl+V with nothing copied | the box | nothing shows | copy something first | S1 | test |
| E12 | 4 | empty | An empty PDF attached | a red chip | "<name> is empty." | remove it | S2 | test |
| E13 | 4 | unsupported input | A file named `.png` whose bytes are a program | a red chip | "<name> is not a PNG: its contents are not a kind the deck shows." | rename it to what it is | S2 | test |
| E14 | 4 | at and past a limit | A PDF of 50 MB, then one byte more | a chip, then a red chip | the name; then "Files can be at most 50 MB." | send its path as text | S2 | test |
| E15 | 4 | failure halfway | An agent attaches a ZIP | the agent's tool answer | "files[0]: <name> can't be attached by an agent. Allowed: PNG, JPEG, GIF, WebP, MP4, text." and nothing is posted | say the file's path in words | S2 | test |
| E16 | 5 | failure halfway | The file is gone when the agent is told | the agent's line | "[file removed] <name>" | ask for it again | S2 | test |
| E17 | 5, 6 | unsupported input | A file name with line breaks, a `·` or reversed text | the agent's line and the download's name | one line, the marks removed | nothing to do | S2 | test |
| E18 | 6 | old data or an older version | A Rune window from before this, shown a PDF | the thread | the name and size, no link | update Rune | S4 | look |
| E19 | 7 | at and past a limit | A 20 GB file dropped | a red chip at once | "<name> is 20480 MB. Files can be at most 50 MB." | send its path as text | S3 | test |
| E20 | 4 | more than one at once | Two uploads that together pass the ticket's 200 MB | the later chip, red | "This ticket already holds 200 MB of media; it frees when the ticket closes." | send its path as text | S2 | test |
| E21 | 2 | failure halfway | A reply fails after a newer file was attached | the note in the reply box | "Your reply may not have got through. Your words and files are still here, so you can send it again.", or the deck's own reason; nothing is posted again by itself | press Send again | S1 | test |

None found: none; categories tried: unsupported input, at and past a limit, empty, repeated, interrupted mid-action, failure halfway, more than one at once, old data or an older version.

## 3. Findings

Read at f1eaf935.

| Fact | Where |
| --- | --- |
| Every web reply box posts to `/reply`, the chat included, and takes drops through `dropFiles(form)` on the first drag | `deck/ui/js/inplace.mjs:61`, `deck/ui/render-parts.mjs:489`, `deck/ui/render-rail.mjs:447` |
| `take(state, transfer)` reads a `DataTransfer`, the type a paste event carries too | `deck/ui/js/media.mjs:188-235` |
| A region holding unsent chips is not redrawn | `deck/ui/js/live.mjs:63` |
| Rune's drops go through `drop_files`; a chip holds a `PathBuf`, so a pasted picture has nowhere to live yet | `deck/rune/src/regions/media.rs:105,756` |
| Rune's text field has `on_input_paste`, giving files, a picture as PNG, and text; false leaves the paste to the field. A test can drive it with `paste_content` | rune 7cba77c, `el/input.rs:209`, `clipboard/content.rs`, `runtime/input/api.rs:165` |
| A copied picture over 32 MB as PNG never reaches that hook | `clipboard/content.rs:112` `MAX_IMAGE_BYTES` |
| The kind comes from the first 64 KB, never the name; no match is a 415 | `deck/media-limits.mjs` `sniff`, `limitRefusal` |
| The file on disk is `<med id>.<ext>`, `ext` from the kind table, so no user text enters a path | `deck/media-store.mjs` `ingest`, `openMedia` |
| A media answer already carries `nosniff` and `default-src 'none'; sandbox`; text is `text/plain` | `deck/media-route.mjs` `serve` |
| An agent's file that is not a picture or text is judged as a recording | `deck/media-store.mjs` `judge`, `recordingRefusal` |
| A file that is not text is one `[file]` line already; its name is cleaned of controls and direction marks | `deck/media-lines.mjs` `entryAt`, `nameOf` |
| Rune holds its own copy of the extension list, and its download cleans the name | `deck/rune/src/client.rs:144`, `deck/rune/src/download.rs` `safe_name` |
| The web draws a text file as a link with no download beside it; Rune has one | `deck/ui/render-media.mjs:46`, `media.rs` `plain_el` |

**Sources**: GitHub's attaching-files help (a named list; 25 MB for documents and archives); OWASP's file upload advice (a named list, a random stored name, a size limit, archives not recommended); MDN on `download` (a header's `filename` beats the attribute).

**Unconfirmed**: that Chrome saves under the link's `download` name when the answer says `attachment` with no filename (S2 behaviour 6 owns it); that Chrome's paste event marks a copied folder as one (S1 behaviour 7); that Rune's clipboard gives Explorer's files as paths on this Windows (S3 behaviour 6).

**API surface**: no route is added. `POST /api/media`, `GET /media/<owner>/<med id>.<ext>`, `/reply` with `files`, `deck_post`/`deck_reply` with `files`, and `pilot wait` keep their shapes (ADR 0297). The change: `ext` gains `pdf`, `zip` and `bin`; the GET for those three answers `application/octet-stream` with `content-disposition: attachment`.

**Security, one line each**

| Risk | Answer | Slice |
| --- | --- | --- |
| File name | never in a path or a header; text only on the page; one cleaned line to the agent; cleaned again by Rune's download | S2, S4 |
| Content type | read from the bytes; the browser's claim is ignored | S2 |
| Download headers | `attachment`, `application/octet-stream`, `nosniff`, `sandbox`, and no filename, so nothing can be injected | S2 |
| HTML and SVG | stored as `.txt`, sent as `text/plain`, never drawn | S2 |
| Programs | stored as `.bin`, never started; only the user can attach one (A3) | S2 |
| Archives | never unpacked, so an archive bomb does nothing here | S2 |
| Size of what is stored | 50 MB a file, 4 a reply, 200 MB a ticket, 2 GB in all; deleted at the ticket's close unless its Gate 2 shows it | S2 |
| Text that reaches an agent | a text file's first 20 lines in 1,500 characters, inside a fence it cannot close; 0 bytes of any other format | S2 |
| The clipboard | read only on the user's own paste into a reply box | S1, S3 |

**Seams**

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| Web paste | `pasteFiles(form, transfer)` in `deck/ui/js/media.mjs` | which part of a copy counts, names, the 4 KB rule; then `take`'s chips and uploads | in-process |
| Kinds | `sniff(head)`, `limitRefusal(...)`, `KINDS` in `deck/media-limits.mjs` | signatures, limits, sentences | in-process |
| Media store | `ingest(owner, source, by)`, `openMedia(owner, file)` in `deck/media-store.mjs` | who may attach what, layout, quota | local-substitutable (temp folder) |
| Media route | `mediaRoute(...)` in `deck/media-route.mjs` | headers, download or shown | in-process |
| Agent lines | `mediaLines(files)` in `deck/media-lines.mjs` | what an agent may read | in-process |
| Rune paste | `media::paste(s, item, content, held_in)` in `deck/rune/src/regions/media.rs` | the same rules as the web's; then `drop_files`' chips and uploads | in-process |

Deletion test: every seam exists but the two paste functions. Without them the choice between text, picture and files would sit in each field's handler, five times in Rune. Nothing is shallow enough to fold, so there is no fold slice.

## 4. Ubiquitous language

- **Paste**: Ctrl+V, or Paste in the menu, with the caret in a reply box.
- **Copy**: what the clipboard holds, which may be text, a picture and files at once.
- **Long text**: pasted text over 4,096 bytes of UTF-8, the size up to which an agent gets a text file whole.
- **Download-only file**: media of kind `file`: stored as it came, only ever downloaded.
- **Shown kind**: a picture, audio, video or text, which the deck can show.

## 5. Locked decisions

- **L1** One upload path. A paste ends in the drop's own chips, `POST /api/media` and `ingest`. Rejected: a paste route of its own, a second place for every limit. The ticket and the brief.
- **L2** Size, limits, storage and clean-up are deck-media's (ADR 0297), and only the kind table grows.
- **L3** The deck-number and tab-name lines are itm_8514c4dbaa75's. The pilot.
- **L4** The run's ADR is `docs/adr/0318-paste-files.md`, numbered at the landing. It extends ADR 0297's list of extensions.

## 6. Assumed decisions

- **A1** The deck takes every format (itm_183c1860cd6c). Tradeoff: programs and archives too. Rejected: a named list, which needs a change per new format.
  Level: functionality
  Verdict: stands — assumed: every format, the user did not answer
- **A2** A new format may be 50 MB (itm_99d48f7f7d99). Tradeoff: four fill a ticket's 200 MB. Rejected: 25 MB and 100 MB.
  Level: functionality
  Verdict: stands — assumed: 50 MB, the user did not answer
- **A3** Only the user can attach the new formats (itm_947653872764). Tradeoff: an agent gives a PDF's path instead. Rejected: agents too, which would let a download hand the user a program an agent fetched.
  Level: functionality
  Verdict: stands — assumed: only the user, the user did not answer
- **A4** HTML, SVG and script files stay text: their source opens in a tab, with a download beside it (itm_b1ef9dc8673c). Tradeoff: not strictly "download", the ticket's word. Rejected: every text file as a download.
  Level: functionality
  Verdict: stands — assumed: source as text with a download beside it, the user did not answer
- **A5** A copy holding text and only a picture pastes the text; copied files always attach (itm_9f0d0f545c4c). Rejected: the picture, or both.
  Level: functionality
  Verdict: stands — assumed: text wins over a lone picture, the user did not answer
- **A6** QA runs on a separate test deck with an empty store, with Rune built from the feature branch (itm_0405ff195f37). Tradeoff: it uses the computer's one clipboard. Rejected: a copy of the user's store.
  Level: functionality
  Verdict: stands — assumed: a separate test deck, the user did not answer
- **A7** A pasted picture is `pasted-image-<n>.png` and a long text `pasted-text-<n>.txt`, `n` the first number no chip of the box uses.
  Level: technical
  Verdict: stands
- **A8** Download-only files are not scanned for credentials, only their names are. Tradeoff: a password inside a PDF is stored until the ticket closes, on this computer. Rejected: unpacking, which line 6 forbids.
  Level: technical
  Verdict: stands
- **A9** A PDF is stored as `.pdf` and a ZIP, Word files included, as `.zip`, everything else as `.bin`, so an agent told to read a PDF can. No stored name can be started by a double click.
  Level: technical
  Verdict: stands
- **A10** Both windows refuse over 50 MB with "Files can be at most 50 MB.", whatever the kind. Tradeoff: a 60 MB video now reads "Files", not "Videos".
  Level: technical
  Verdict: stands
- **A11** A long text pasted when 4 files are held is not put in the box; the note says why and the clipboard still has it.
  Level: technical
  Verdict: stands

red team: a first cut had Rune's drawing of new formats beside Rune's paste. Both edit `media.rs`, so S4 comes after S3.
red team: once any bytes are a kind, `sniff` never answers null, and a `.png` holding a program would be taken as a download. S2 keeps the refusal whenever a name claims a shown kind its bytes deny.
red team: the recording rule would tell an agent its ZIP is a bad recording. S2 gives that refusal its own sentence, before the recording rule.
red team: `inplace.mjs` makes a form ready on its first drag, so a paste before any drag would find no chips. S1 calls `dropFiles` first.
red team: macOS puts a copied file's name beside it as text, so "text wins" would paste the name. A5 lets text win only over a lone picture.

## 7. Out of scope

- Previews of PDF or Office files, and unpacking an archive.
- Pasting outside a reply box.
- Agents attaching the new formats (A3), and a password scan inside files (A8).
- A copied picture over 32 MB in Rune: its clipboard drops it, so nothing shows. Saving it as a file works.
- Moving Rune's reply box, which is itm_a3d857cbdd07's.

## 8. Slices

Width 3; longest stem 2

| Slice | Title | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | Ctrl+V attaches in the web reply boxes | 1, 2, 3, 7, 8 | `deck/ui/js/media.mjs`, `deck/ui/js/inplace.mjs`, `deck/ui/js/reply.mjs`, `deck/ui/deck.css`, `deck/ui/render-parts.mjs`, `deck/test/media-paste.test.mjs` (new), and the tests S1.md names | – | `pilot:typescript-reviewer` | [S1](slices/S1.md) |
| S2 | The deck takes any format and only ever hands it back | 4, 5, 6 | `deck/media-limits.mjs`, `deck/media-store.mjs`, `deck/media-route.mjs`, `deck/ui/render-media.mjs`, `docs/adr/0318-paste-files.md` (new), `deck/README.md`, `GLOSSARY.md`, `deck/test/media-any.test.mjs` (new), `deck/test/media-limits.test.mjs`, `deck/test/media-store.test.mjs` | – | `pilot:typescript-reviewer` | [S2](slices/S2.md) |
| S3 | Ctrl+V attaches in Rune's reply box and chat | 1, 2, 3, 7 | `deck/rune/src/regions/media.rs`, `deck/rune/src/regions/reply.rs`, `deck/rune/src/regions/chat.rs`, `deck/rune/tests/deck/media_paste.rs` (new), `deck/rune/tests/deck/main.rs` | – | `pilot:rust-reviewer` | [S3](slices/S3.md) |
| S4 | Rune shows and downloads the new formats | 4, 6 | `deck/rune/src/client.rs`, `deck/rune/src/regions/media.rs`, `deck/rune/tests/deck/media_any.rs` (new), `deck/rune/tests/deck/main.rs` | S2 (`KINDS`), S3 (`media.rs`) | `pilot:rust-reviewer` | [S4](slices/S4.md) |

S1 is the walking skeleton: a pasted screenshot goes from the clipboard through the existing upload to a file on the sent reply.

**Shared with other runs**, checked against every unlanded branch on 2026-12-24; none edits a code file owned here.

| Ticket | Shared file | Order |
| --- | --- | --- |
| itm_8514c4dbaa75, status line and tab names, building | `deck/README.md`, `GLOSSARY.md` | it lands first; S2 adds its lines on top |
| itm_820462de450e, signed | none; it edits `tickets.rs` and `deck.css`, which no slice here touches | any |
| itm_612560564b24, deck in memory, signed | none; media are files beside the store | any |
| itm_a3d857cbdd07, Rune like the web deck, unplanned | `reply.rs`, `chat.rs`, `media.rs` | this ticket first; that plan keeps the paste handlers when it moves the box |

## 9. Acceptance evidence

On the separate test deck (A6), in the browser and in the Rune window from the feature branch:

1. Take a screenshot, press Ctrl+V in a thread's box, then copy two files in Explorer and paste. Three chips show, then three files on the sent reply. Again in Rune's reply box and its chat (spec 1).
2. Paste a picture over 5 MB: the red sentence a drop gives (spec 2).
3. Copy a long log and paste it: a `pasted-text-1.txt` chip. The agent's message shows its path, size and first lines. A short sentence still pastes as text (spec 3).
4. Attach a PDF, a ZIP, a Word file and a small harmless program, and download each: equal sha256 (spec 4).
5. Read the agent's message for them: one line each (spec 5).
6. Press an attached web page: its source shows as text, nothing is drawn. Press the PDF: it downloads (spec 6).
7. Drop a 51 MB file: the red sentence comes at once, with no upload in the network panel (spec 7).

## 10. Status table

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 1, 2, 3, 7 |
| S2 | planned | – | – | – | – | 4, 5, 6 |
| S3 | planned | – | – | – | – | 1, 2, 3, 7 |
| S4 | planned | – | – | – | S2, S3 | 4, 6 |
| Paste files, and any file format | planned | feat/paste-files | – | – | S1-S4 | 1-7 |
