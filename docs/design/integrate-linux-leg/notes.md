# integrate-linux-leg: design notes

## The after bar (spec 4, A2)

The measure from the problem analyst's logbook (itm_3b13c5738c96), copied here because its only copy was in a temp scratchpad. Save it outside the repository as `gaps.mjs` and run `node gaps.mjs <repo> [since]`. It prints the median minutes between consecutive `feat(<slug>): S<n>` commits of one feature per day, skipping gaps over 240 min. Before values: 12-05..12-07 median 23.0; 11-16..11-20 9.8-11.2.

```js
// After-bar measure: median minutes between consecutive slice integrations of one feature, by period.
// node gaps.mjs <repo> [since] ; same rule as the logbook's Distinctions entry (distinct feat(<slug>): S<n>, gaps <= 240 min).
import { execSync } from 'node:child_process';
const repo = process.argv[2];
const since = process.argv[3] || '2026-11-14';
const out = execSync(`git log --all --since=${since} --format=%ct%x09%s`, { cwd: repo, maxBuffer: 1e8 }).toString().trim().split('\n');
const seen = new Set(); const f = {};
for (const l of out) {
  const [ct, s] = l.split('\t'); const si = s.match(/^feat\(([^)]+)\): (S\d+)\b/);
  if (!si || seen.has(si[1] + ' ' + si[2])) continue; seen.add(si[1] + ' ' + si[2]); (f[si[1]] ??= []).push(+ct);
}
const g = {};
for (const ts of Object.values(f)) {
  ts.sort((a, b) => a - b);
  for (let i = 1; i < ts.length; i++) { const gap = (ts[i] - ts[i - 1]) / 60; if (gap > 240) continue; const d = new Date(ts[i] * 1000).toISOString().slice(0, 10); (g[d] ??= []).push(gap); }
}
const med = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
for (const d of Object.keys(g).sort()) console.log(d, 'gaps', g[d].length, 'median min', med(g[d]).toFixed(1));
```

## Base

`feat/handoff-trace` cdd453a is red on `scripts/test/glossary.test.mjs:63` (`119 !== 115`), reproduced locally on 2026-12-07 (A1).

## Cancelled legs

`gate.yml` cancels in-progress PR runs, so an intermediate tip's macOS and Windows jobs read as `fail` (cancelled) once the next slice is pushed. Nothing reads an intermediate tip after that: integrate reads the current tip, and land and gate2 read the feature tip.
