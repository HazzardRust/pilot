---
status: proposed
date: 2026-12-28
tags: [deck, media, security, downloads, attachments]
supersedes: []
superseded_by: []
paths: [deck/media-limits.mjs, deck/media-store.mjs, deck/media-route.mjs, deck/ui/render-media.mjs]
---
# The deck takes any file, and one it cannot show is only ever downloaded

We decided that the user can attach a file of any format up to 50 MB. A file the deck cannot show, such as a PDF, a ZIP or
a program, is a download-only file: stored byte for byte, never opened, unpacked or run, and only handed back. This extends
ADR 0297, whose store, limits, routes and clean-up stand; its list of extensions gains `pdf`, `zip` and `bin`.

- **The kind still comes from the bytes.** A PDF is stored as `.pdf` and a ZIP, Word files included, as `.zip`, so an agent
  told to read one can. Everything else is `.bin`, so no stored file starts on a double click. A name that claims a kind
  the deck shows, on bytes that deny it, is still refused: a program named `shot.png` is not taken.
- **The answer is always a download.** A download-only file is sent as `application/octet-stream` with
  `content-disposition: attachment`, `nosniff` and a sandbox policy. The header carries no file name, so no user text
  enters a header; the page's link gives the browser the name.
- **HTML, SVG and script files stay text.** Their source opens in a tab as `text/plain`, with a download beside it.
- **Only the user can attach a download-only file.** An agent gives the path in words. Letting agents attach one would let
  a download hand the user a program an agent fetched. For the same reason an agent's picture, MP4 or text whose name has
  an ending that does not fit its bytes gets the fitting one added, so `fix.bat` is shown and saved as `fix.bat.txt`. This
  covers `deck_post` and `deck_reply`, not a process that holds the deck's secret and uploads as the user.

We rejected a named list of formats, which needs a change for each new one; 25 MB and 100 MB as the limit; sending every
text file as a download; and looking inside archives, which is where an archive bomb would do harm.

**Consequences**: four files at the limit fill a ticket's 200 MB. A download-only file is not scanned for a credential,
only its name is, so a password inside a PDF stays on this computer until the ticket closes. The user's own program opens
the file after the download, and nothing here makes a hostile file safe there. A text file
an agent attached before this change keeps the name it was stored under, so one named `fix.bat` can now be downloaded as
`fix.bat` until its ticket closes and the file is removed; we accept that leftover rather than rename stored files.
A file name stored before this change also keeps any direction marks it holds, and the page shows them raw until that
ticket closes.
