# Standing brief: analyst-redesign

## Repository
`C:/Users/jrylk/Projects/pilot`. This is the shared checkout; never work in it.

## Base and PR target
The base for slices is `feat/analyst-redesign`, cut from `design/analyst-redesign` on `hazzardrust-pilot` (cf8ba780). No slice starts before self-right (`itm_820462de450e`) is on `hazzardrust-pilot` and merged in. The feature PR targets `hazzardrust-pilot`.

## Remote
Remote: origin

## Gate
`npm test`. It runs past the tool's 600 s timeout, so run it in the background, and only one large run at a time on this machine. `npm run test:changed` is the slice selection; `pilot test --since <ref>` takes a space. Never touch the user's deck on port 4321.

## Known flaky tests
None known.

## Commit trailer
```
Co-Authored-By: Claude <your model> <noreply@anthropic.com>
```
With your own model's name.

## PR footer
```
🤖 Generated with [Claude Code](https://claude.com/claude-code)
```

## Live root
```
C:\Users\jrylk\.claude\pilot\live untrusted
```

## PR titles
- A slice: `feat(analyst-redesign): S<n> <title>`, the title lower-case first.
- A fix round: `fix(analyst-redesign): <what>`.
- The feature PR: `feat(analyst-redesign): every proposal shows a redesign beside the cheapest fix`.
