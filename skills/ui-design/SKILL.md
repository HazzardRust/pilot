---
name: ui-design
description: The look step for any feature with a surface someone looks at, on any stack. Use when a plan is surface true, when shaping or checking how a screen looks, or when capturing a screen in light or dark mode without touching a window.
---

# UI design: the look step

One step for every stack (ADR 0210). What a stack contributes is a **surface adapter**: a `surface.json` beside
its token file. The commands below read that file and nothing stack-specific.

An architect planning a screen follows [screen-plan.md](screen-plan.md): its picture, and the list of its functions.

## The surface adapter

```json
{
  "name": "surface-web",
  "tokens": "tokens.json",
  "rules": "DESIGN.md",
  "preview": "index.html",
  "screens": { "home": "#home", "settings": "#settings" },
  "open": { "kind": "web", "page": "index.html" }
}
```

- Every path is relative to the `surface.json`, and stays inside the repository; `../DESIGN.md` is fine.
- `tokens`: the stack's own token file, the only place a value is defined. Colours are `{ "light", "dark" }` pairs.
- `rules`: the surface's committed ruleset, its rules, what each token means and its known gaps. Required.
- `preview`: a page drawn from the token file, which `pilot look shape` opens the playground on.
- `screens`: each screen's start-up route. For `web` a route is a query (`?…`) or a fragment (`#…`) on the page.
- `open` is one of three kinds, and none takes a shell line:
  - `{ "kind": "web", "page": "index.html" }`: a headless Chromium-family browser found on the machine, with a
    throwaway profile. Set `PILOT_LOOK_BROWSER` to its absolute path when the lookup does not find it.
  - `{ "kind": "running" }`: the same browser on a page an app serves on this machine; see "Capture a running page".
  - `{ "kind": "command", "argv": ["app", "--open", "{route}", "--mode", "{mode}", "--snap", "{out}"] }`: run in
    the `surface.json`'s directory with only `{route}`, `{mode}` and `{out}` replaced, each inside its own element.

The worked web example is `fixtures/surface-web/`.

## The look step

1. Before a surface is built, it has a `surface.json`, a token file and a `DESIGN.md`.
2. Capture each screen the slice changes in both modes, and look at both PNGs:

   ```
   pilot look snap <surface.json> <screen> --mode light --out <screen>-light.png
   pilot look snap <surface.json> <screen> --mode dark  --out <screen>-dark.png
   ```

   The capture starts one process with the screen already open; it never moves the mouse, sends a key or takes a
   picture of the user's screen. Exit 0 prints the PNG's path; 1 names what failed; 2 is a usage error.
   Make the folder `--out` names first: a missing one fails as "the capture wrote no" picture.
3. Where the slice names a `Picture:`, join it to your capture of the same screen, the picture first, and
   look. A picture that holds both modes takes both captures after it, one mode takes one:

   ```
   pilot look pair <picture>.png <screen>-light.png <screen>-dark.png --out <screen>-pair.png
   ```

   It takes 2 to 4 PNGs from any tool, scales them to one height and labels each with its file name, so it works
   where there is no `surface.json` too.
4. A colour or spacing change is a token change in the token file, never a literal in the surface's code.
5. Before the user looks, walk the four checklists below on the running surface, in both modes.

### Capture a running page

A page that an app serves on this machine has `"open": { "kind": "running" }`, its routes paths such as `/items`. Start
the app with made-up data, then name its address:

```
pilot look snap <surface.json> <screen> --mode light --at http://127.0.0.1:<port> --out <screen>-light.png
```

- Only this machine's own addresses are taken: `127.0.0.1`, `localhost` or `[::1]`. The page can reach no other address.
- **Behind a sign-in**: add `--sign-in <file.html>`, a page on this machine that signs in and forwards to the app. It
  is opened first in the same throwaway browser profile. It holds a key, so it stays outside the repository and is
  deleted after the capture.
- A page that answers an error, or is under 2% drawn, exits 1 and leaves no picture.

## Checklists

Each is a table of what to check, how to probe it on the running surface, and what passes, on any stack. A probe
acts only on a process and window you started, through its own driver; it never sends input to, captures or
changes the user's desktop, windows, clipboard or settings, and the loading agent's own rules still hold.

- [defaults](checklists/defaults.md): library defaults to override, such as focus rings, selection colour,
  scrollbars, the title bar and fonts.
- [interaction](checklists/interaction.md): hover, select, Tab and press, each probed live; every icon-only
  control names itself.
- [parity](checklists/parity.md): region by region against the slice's picture, and function by function against the
  running reference and its code.
- [platform](checklists/platform.md): what the reference platform gives free, such as resize, snap, keyboard
  and copy.

## Commands

| Command | Does |
| --- | --- |
| `pilot look snap <surface.json> <screen> [--mode light\|dark] [--out <png>] [--at <url>] [--sign-in <file.html>]` | one PNG of a screen in a mode (default light, `<screen>-<mode>.png`) |
| `pilot look pair <png> <png> [<png>] [<png>] [--out <png>]` | one labelled image of 2 to 4 PNGs side by side |
| `pilot look shape <surface.json>` | open the token playground in a browser on the surface's own preview page |
| `pilot look apply <export.json> <surface.json>` | lay a playground export onto the surface's token file, only the changed leaves |
