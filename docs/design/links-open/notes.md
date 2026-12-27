# links-open: design notes

- The address pattern in S1's Interface was probed on a scratch copy of `markdown.mjs`, not in the repository. A first pattern that listed a bracket group only at the end still cut `x_(y)` to `x_(y`; the group has to sit in the repeated part.
- `(?<!\w)` before the address keeps `xhttp://a.test` text, as rune-kit does. The two rules still differ: rune-kit links after a space, `*`, `_`, `~`, `[` or `(` only, so `"http://a.test"` in quotes is a link in the web deck and text in Rune.
- 64 KiB on one line, worst of 23 kinds: ` http://%` repeated, 141 ms; `x` repeated, 47 ms, same run.
