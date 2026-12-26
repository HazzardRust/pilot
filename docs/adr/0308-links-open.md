---
status: proposed
date: 2026-12-26
tags: [deck, rune, markdown, links]
supersedes: []
superseded_by: []
paths: [deck/ui/markdown.mjs, deck/ui/render-cards.mjs, deck/view/status.mjs, deck/view/queue.mjs, deck/rune/src/theme.rs]
---
# A plain address in a message is a link, and this deck's own thread address opens in the window

An address typed in a message looked like a link in the Rune window and did nothing, and was plain text in the web deck. We decided that a plain `http://` or `https://` address is a link in both decks, by one rule on the web side, `URL_IN_TEXT` in `deck/ui/markdown.mjs`, which the State cell and the ranges Rune is sent also read, and by rune-kit's own finder in the window. On the web the rule runs after escaping: the address's run is unescaped, matched, and the match escaped again, so what is stepped over is exactly what was matched; an address no browser takes stays text and is stepped over whole, and a run ends where the address can, because reading to the next space at each address took 8 s for 64 KiB of `http://a)&`. A written link may also go to `/thread/<id>`, let through by its exact shape beside `safeHref`; every other relative path stays refused. A written link's words are read with no address rule, so a link never holds a link. In the Rune window an address that opens with exactly the base the window talks to and goes on `/thread/<id>` opens that thread there; every other goes to the browser, its path's `{`, `[` and the like percent-encoded, since rune's opener refuses them as typed. The window's link handler is attached only to a text holding `](`, `://` or `www.`, since it turns off rune-kit's parse cache. A card's preview ends before an address its cut falls inside, from one `cutBody` for both decks. Rejected: a second address pattern for messages (it would drift from the State cell's); a base for `new URL` (it lets every relative path through); `localhost` or any `/thread/` address as this deck's own (it takes another deck's thread for this one's); the handler on every message; and drawing a half address as text, which Rune could only do with a new field and a second drawing path.

**Consequences**: messages stored before this gain links; a `www.` address is a link in the Rune window and text in the web deck; the two finders still differ at the edges, such as an address in quotes, which only the web deck links; a card can end short of 400 characters, and shows none of a body that is one longer address; and an address with a stray `%` is a link in the window whose press rune still refuses.
