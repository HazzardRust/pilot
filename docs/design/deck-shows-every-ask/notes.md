# Design notes: deck-shows-every-ask

- #235's anchors were read on 0.9.17. At 567ee6b2, stuck-stash (PR #237, merged into `hazzardrust-pilot` 2026-12-08) had already exempted questions and walkthroughs from the fold and printed `DEFAULT`. #237's `Closes #235` did not fire because it never landed on `main`.
- #254's render faults are Rune's, not the HTML page's. `renderMarkdown('a\nb\nc')` → `<p>a<br />b<br />c</p>`, and the HTML body links no ids. The id-to-title swap is the view's (`view/thread.mjs` `linked`), and the merged lines come from Rune drawing with `theme::markdown`.
- Rune's walkthrough thread shows no detail at all, since the view sends no URL, login, dir or screens. That is why the user saw only the body: the "big blurb".
- QA's `comment` table never reaches the thread, only the record and the PR (`server-tools.mjs:369`).
- After the stuck-stash S4 change, the HTML fold is effectively empty in real use, which stuck-stash noted as a subtraction candidate. This run leaves it alone.
- cargo is on this machine (`~/.cargo/bin/cargo.exe`), so Rune builds locally for QA. CI also runs `cargo test` in `ci.yml`.
