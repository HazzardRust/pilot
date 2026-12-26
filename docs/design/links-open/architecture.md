# links-open: links in messages open when pressed

Ticket `itm_043ccddd6ef2` · base `hazzardrust-pilot` (2517f2af) · ADR 0308 (`docs/adr/0308-links-open.md`)

## Overview

- **What changes**: A web address in a message is a link you can press, in the Rune window and in the web deck. A written link to a thread opens that thread in both. In the Rune window, an address of this deck's own thread opens there, not in a browser.
- **Why**: "i cant click that link for some reason - we need to fix that". The address looked like a link and did nothing.
- **What you'll notice**: Addresses are underlined and open when pressed. Addresses inside code stay plain text. A card's short preview leaves out an address it would have cut in half.
- **Can it be undone**: Two-way door; a revert undoes it and no stored message changes. It affects everyone who reads messages in either deck.

## 1. Problem

The user: "i cant click that link for some reason - we need to fix that". A plain address in a message does nothing in the Rune
window and is plain text in the web deck. A written `[words](/thread/<id>)` is dead in the web deck. A full address of the deck's
own thread leaves the Rune window for a browser that may not be signed in (401 with no cookie, ticket logbook C3).

## 2. Spec

Lines 1-8 are the ticket's, agreed on itm_facc96b5e6fa; 9-11 were found in planning and added by the pilot.

| # | Behaviour | Evidence and bar |
| --- | --- | --- |
| 1 | In the Rune window a plain `http://`, `https://` or `www.` address in a message can be pressed, with or without bold text before it. | Rune test: a press on each of the 3 message shapes, and on 1 `www.` address, opens something (before: 0 of 3). |
| 2 | In the Rune window this deck's own thread address opens that thread in the window; any other address goes to the browser. | Rune test: own address, 0 browser requests and the thread on screen (before: 1 request); the same path on another port, on `localhost` and on another host, 1 request each. |
| 3 | In the web deck a plain `http://` or `https://` address in a message is a link to exactly that address. | `renderMarkdown` test: 3 of 3 shapes hold 1 `<a>` (before: 0 of 3); `<address>`, `address.`, `?a=1&b=2` and `x_(y)` each link to exactly the address (practitioner: the GFM autolink rules, which rune-kit follows). |
| 4 | A written `[words](/thread/<id>)` link opens the thread in both decks. | `renderMarkdown` test: 1 `<a href="/thread/<id>">` (before: 0); Rune's `pressing_an_inline_title_opens_its_thread` stays green. |
| 5 | Every other relative path, and every scheme past http and https, stays refused in the web deck. | `renderMarkdown` test: `/other`, `//evil.test/a`, `javascript:1` and `/thread/` with a bad id hold 0 `<a>`. |
| 6 | An address in code stays text, a message reads and copies as posted, and a long one-line message stays quick to draw. | Tests: code span and fence hold 0 `<a>`; typed `&lt;`, `&quot;`, `&#39;` in an address come out escaped, 0 raw; 64 KiB of refused addresses on one line is read once, not once per address; the existing copy, hostile-input and long-line tests stay green. |
| 7 | Rune's parse cache stays on for a message with no link and no address. | Read: `theme::markdown` attaches the handler at 1 place, under 1 test of the text. |
| 8 | It works for real in both decks. | Look: on a scratch deck, 1 chat reply pressed in the Rune window and in a browser opens the thread in each. |
| 9 | *found* A written link whose words are an address stays one link, to where it was written to go. | `renderMarkdown` test: `[http://a.test](http://b.test)`, plain and bold, holds exactly 1 `<a>`, to `http://b.test/`. |
| 10 | *found* A card's preview never links to half an address, in either deck (*assumed A1*). | Test: a body whose 400th character falls inside an address gives 0 links to a shortened address on the web card and in the excerpt Rune is sent. |
| 11 | *found* An address inside `<` and `>` in a slice's State cell links without the `>`. | Test: `<http://x.test>` gives 1 link to `http://x.test` in both decks' data (before: `http://x.test>`). |

### 2.1 Edge cases

| # | Spec | Category | Case | Where it shows | What it says | What they can do next | Slice | Evidence |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| E1 | 3 | unsupported input | `http://%zz/`, an address no browser accepts | the web message | the text as posted, no link | copy it and correct it | S1 | test |
| E2 | 3, 6 | unsupported input | An address with a quote that tries to add an attribute, `http://a.test/"onmouseover="x` | the web message | the address as text, its quotes escaped; one link, no second attribute | nothing to do | S1 | test |
| E3 | 6 | at and past a limit | 64 KiB of `http://%[` on one line | the web message | the text as posted; the page draws as before | nothing to do | S1 | test |
| E4 | 10 | at and past a limit | A body cut at 400 characters inside an address | the card, both decks | the text before the address; the web card's `…` as today | open the thread and press the whole address | S1 | test |
| E5 | 10 | at and past a limit | An address that ends exactly at character 400 with a space after it | the card, both decks | the whole address, a link | press it | S1 | test |
| E6 | 2 | more than one at once | Two decks on ports 4321 and 43210; a message in one names a thread of the other | the browser | that deck's page | read it there | S2 | test |
| E7 | 2 | unsupported input | This deck's address with a bad thread id, or another page of it | the browser | the deck's own page or refusal | go back to the window | S2 | test |
| E8 | 2 | failure halfway | This deck's thread address whose thread is gone | the Rune window | what the window says today for a missing thread | press Back | S2 | look |
| E9 | 4 | old data or an older version | Messages stored before this change | both decks | the same text, its addresses now links | press them | S1, S2 | look |
| E10 | 1 | repeated | Two addresses in one message | the Rune window | two links, each to its own address | press either | S2 | test |

None found: 5, 7, 8, 9, 11; categories tried: unsupported input, empty, repeated, interrupted mid-action, more than one at once.

## 3. Findings

- **Rune already finds the addresses.** rune-kit's `markdown/autolink.rs:7-90` (rev 7cba77c) links bare `http://`, `https://` and `www.`, skips code and written links, trims punctuation and balances brackets. `links.rs`: without a handler links are styled text only. `deck/rune/src/theme.rs:481` attaches the handler only when the text holds `](`. The ticket's experiment C1 (add `://`) turned 0 of 3 into 3 of 3.
- **The handler costs the cache.** `rune-kit/src/markdown.rs:448-450`: no render cache once `on_link` is set.
- **The window's own address.** `theme.rs:538` `open_link` knows `/thread/<id>` only. `State.pending.deck` is set by tests only; `grep pending.deck deck/rune/src` shows no assignment, so the real window reads the environment through `regions/media.rs:623` `deck_of`. `client.rs:205` `base` is `http://<host>:<port>`, `localhost` already turned into `127.0.0.1`. The daemon prints `http://127.0.0.1:4321/thread/<id>` (its answer to this run's own post).
- **The web has no address rule.** `deck/ui/markdown.mjs:112-128` `INLINE_RULES`; `renderLink` :137 calls `safeHref`, whose `new URL(url)` has no base, so `/thread/<id>` is refused.
- **An address rule exists, for one cell.** `deck/ui/render-strip.mjs:25` `URL_IN_TEXT`, also read by `deck/view/status.mjs:47`, which sends Rune its ranges. Its last character class lets `>` in, and it cuts `x_(y)` to `x_(y`.
- **Two copies of the card's cut.** `deck/ui/render-cards.mjs:202-211` and `deck/view/queue.mjs:25-28`: six lines or 400 characters, by hand in each.
- **Probe of the web rule** (a scratch copy of `markdown.mjs` with L1-L3 applied, run with node): 33 of 33 shapes as the spec says; 64 KiB one-line inputs, 23 kinds, at most 141 ms, against 47 ms for 64 KiB of `x` in the same run.
- `titled()` (`deck/view/thread.mjs:85`) already leaves a bare address and a written destination alone (`deck/test/view-thread.test.mjs:214`), so Rune receives addresses as posted.
- **unconfirmed**: a press on an own address in the real window, where the base comes from the environment; S2's behaviour 2 owns it.
- **Overlaps.** `feat/build-in-layers` changes 1 line of `render-strip.mjs` and 2 of `view/status.mjs`, near none of ours. `paste-files` (awaiting Gate 1) owns `media.rs` and `tests/deck/main.rs`; S2 changes one word in the first and adds one line to the second. itm_a3d857cbdd07 redraws Rune later and inherits `theme::markdown`.

**Seams**

| Seam | Interface | Folded behind it | Category |
| --- | --- | --- | --- |
| `deck/ui/markdown.mjs` | `renderMarkdown(text, opts)`, `renderMarkdownLine(text)`, `URL_IN_TEXT` | the one address rule, moved from `render-strip.mjs`; escaping, `/thread/<id>` | in-process |
| `deck/ui/render-cards.mjs` | `cutBody(body)` | the card's cut, today written twice, and the half address | in-process |
| `deck/view/status.mjs` | `statusView` | the State cell's ranges, unchanged but for the rule's new home | in-process |
| `deck/rune/src/theme.rs` | `markdown(source, dark)` | when to attach the handler, own address or browser | local-substitutable (a scratch deck) |

Deletion test: without `cutBody` the cut and its half-address rule live in 2 files; without `URL_IN_TEXT` in `markdown.mjs` the web has 2 address rules. Both stay.

## 4. Ubiquitous language

- **Plain address**: a web address typed in a message with no link syntax around it.
- **Written link**: `[words](destination)`.
- **Own address**: a plain address or destination that opens with this window's own base and goes on `/thread/<id>`.
- **Half address**: an address the card's cut falls inside.

## 5. Locked decisions

- **L1** One address rule for the web, `URL_IN_TEXT`, moved to `markdown.mjs`; it stops at `<`, `>` and an unmatched `)`. The State cell and Rune's ranges read it. Rejected: a second pattern in `markdown.mjs`, which would drift. (pilot)
- **L2** On escaped text the rule undoes the escaping of the run, matches the raw rule, and escapes the match again, so what is consumed is exactly what was matched. Rejected: a pattern written for escaped text; the ticket's trial took one entity too many (`&amp;gt`). (pilot)
- **L3** `/thread/itm_<12 hex>` is let through in a written link only, by an exact pattern, beside `safeHref`. Rejected: giving `new URL` a base, which lets every relative path through (spec 5).
- **L4** Own address is an exact match on the window's base, read as the real window reads it (`deck_of`). Rejected: `localhost` as an alias; any `/thread/` address, which takes another deck's for this one. (ticket, pilot)
- **L5** The Rune handler is attached when the text holds `](`, `://` or `www.`. Rejected: always, which turns the parse cache off for every message (ticket).
- **L6** A written link's words are read with no address rule, at any depth. Rejected: a pass that removes nested links afterwards.
- **L7** An address the browser would refuse is written out as text and stepped over whole. Rejected: trying again from its next character, which reads a long line once per address.
- **L8** Grilling level: No grilling (the user, itm_23f6147147ab, 2026-12-26T05:56:20Z). A1 stands assumed and no question was posted on it.

## 6. Assumed decisions

- **A1** The card's preview ends just before a half address, in both decks, from one `cutBody`. Default: so. Trades: the reader sees no part of that address on the card. Rejected: drawing the half address as text, the pilot's first wish. rune-kit links every bare address it draws and can only be told not to for a whole text, so Rune would need a new field and a second drawing path for this one case. Level: technical.
  Verdict: stands
- red team: a test that sets `pending.deck` passes while the real window, which never does, still opens the browser. S2's test leaves it unset and sets the environment (L4).
- red team: with a plain new web rule `[http://a](http://b)` nests a link in a link, a shape agents write often. Became L6 and spec 9.
- red team: `http://%[` repeated re-reads the line from every address. Became L7 and E3.
- red team: `strip_prefix` on port 4321 leaves `0/thread/…` for port 43210, which is not a thread path, so it goes to the browser. E6 pins it.
- red team: S1 changes the excerpt Rune draws and S2 how Rune draws it; no shared file or signature, and either can land first. Between them a Rune card could link a half address only on the feature branch.

## 7. Out of scope

Bare `/thread/<id>` paths and bare ids in the web deck; `www.` in the web deck (the ticket names http and https there); mailto links;
a State cell's own-thread address opening inside Rune; `localhost` as this deck's name; signing a browser in; the reply box's preview.

## 8. Slices

Width 2; longest stem 1

| Slice | Spec | Files owned | After | Reviewers | File |
| --- | --- | --- | --- | --- | --- |
| S1 A web message's addresses and thread links open | 3, 4, 5, 6, 8, 9, 10, 11 | `deck/ui/markdown.mjs`, `deck/ui/render-strip.mjs`, `deck/ui/render-cards.mjs`, `deck/view/status.mjs`, `deck/view/queue.mjs`, `deck/test/markdown-links.test.mjs` (new), `docs/adr/NNNN-links-open.md` (new) | – | `pilot:typescript-reviewer` | [S1](slices/S1.md) |
| S2 A Rune message's addresses open, this deck's in the window | 1, 2, 4, 6, 7, 8 | `deck/rune/src/theme.rs`, `deck/rune/src/regions/media.rs`, `deck/rune/tests/deck/links.rs` (new), `deck/rune/tests/deck/queue.rs`, `deck/rune/tests/deck/main.rs` | – | `pilot:rust-reviewer` | [S2](slices/S2.md) |

Walking skeleton: S1, one address from a posted message to a link a browser follows. S2 is its own path and runs beside it.
Size: about 70 lines of code and 190 of tests over both. Security is reviewed once, on the whole feature: the web rule reads hostile text.

## 9. Acceptance evidence

On a scratch deck, open in the Rune window and in a browser; never the user's deck on port 4321.

1. A chat reply reads "Please open it and press **Reopen**: " and the scratch deck's own thread address. Pressed in Rune, the thread opens in the window and no browser opens (spec 1, 2, 8).
2. The same reply pressed in the browser opens the thread (spec 3, 8).
3. `[words](/thread/<id>)` opens the thread in both (spec 4).
4. An outside address opens the browser from Rune (spec 2).
5. A message with an address in code shows it as text in both (spec 6).
6. A card whose body is cut inside an address shows no part of it as a link (spec 10).

## 10. Status table

| Slice | State | Branch | PR | Worktree | After | Spec |
| --- | --- | --- | --- | --- | --- | --- |
| S1 | planned | – | – | – | – | 3, 4, 5, 6, 8, 9, 10, 11 |
| S2 | planned | – | – | – | – | 1, 2, 4, 6, 7, 8 |
| Links in messages open | planned | feat/links-open | – | – | S1, S2 | 1-11 |
