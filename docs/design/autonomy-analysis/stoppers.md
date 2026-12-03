# Stopper ledger: autonomy-analysis

Every stop since 2026-11-21 after which an unattended run waited on the user or ended part-built (§4), counted
from the home store and ranked by minutes lost. Each row names the command that recounts it. Only counts, ids,
timestamps and paths are here (L5).

Cutoff: 2026-12-03T12:00:00Z

Window: 2026-11-21T11:59Z (the first `classifier.log` row, L4) to the cutoff. Column `night 12-03` counts the
events in the 24 hours before the cutoff (2026-12-02T12:00Z to 2026-12-03T12:00Z).
A star marks the rows that together pass 80 % of the minutes.

| kind | count | minutes | share | cum % | night 12-03 | source | command | known as |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| * blocking question waits for the user's answer | 137 | 22004 | 57.4 % | 57.4 % | 8 | `deck.json` items, `kind: question`, `blocking`, first `user` reply | C1 | new |
| * question closed by the deck's timer, user away | 201 | 9695 | 25.3 % | 82.7 % | 33 | `deck.json` items, `resolvedBy: deck` | C2 | new |
| idle nag on a waiting ticket | 39 | 5811 | 15.2 % | 97.8 % | 8 | `deck.json` items, `idleNoted` or `crewWaitNoted` | C3 | new |
| voided call or classifier outage (mixed) | 608 | >= 547 | 1.4 % | 99.3 % | 90 | `classifier.log`, `verdict: no-verdict` | C4 | `itm_ddbd9b006a99` ticketed (cause `itm_d14e9f571444`) |
| red gate past the implementer (integrate, land, lander, QA, sync) | 24 | 226 | 0.6 % | 99.9 % | 15 | `~/.claude/pilot/tests/ledger.jsonl`, `exit` not 0 | C5 | `itm_0385640d8802` ticketed (view-pool flake) |
| hand-off failed or let go | 8 | 33 | 0.1 % | 99.9 % | 1 | `handoff-trace.jsonl`, `step: failed` or `letgo` | C6 | new |
| deck not answering a hand-off read | 35 | >= 21 | 0.1 % | 100.0 % | 15 | `wrapper.log`, `deck did not answer`, `deck read failed`, `ECONNREFUSED` | C7 | new |
| real refusal by auto mode | 49 | >= 1 | 0.0 % | 100.0 % | 10 | `classifier.log`, `verdict: refused` | C8 | new (analysed, no cause: `itm_823a16499a18`, `itm_10a3455b3bb9`) |
| lost trailers at a clear | >= 1 | n/r | – | – | n/r | `deck.json` `records[].record.friction`, `what` naming a trailer and a clear | C9 | new |

Total minutes: 38338 (rows with a number). `n/r`: not in the record.

How each minutes figure is measured:

- C1: from the question's `postedAt` to the user's first reply. A non-blocking question is left out, because its run carried on.
- C2: from `postedAt` to `resolvedAt`. None of these is `blocking`, so this is the time the item stayed open, an upper bound on the wait.
- C3: from the idle mark to the ticket's next reply. It includes tickets that were waiting on CI rather than the user.
- C4, C7, C8: the blocked span, the sum of gaps of up to 10 min between one agent's (C7: the log's) consecutive rows, a lower bound. The wait that followed a block is not recorded, so these rank low on minutes while they rank high on count.
- C5: the red run's own `minutes`. A rerun or a flake hunt after it is not counted.
- C6: from the trace step to its hand-off item's `resolvedAt`, 0 when the item is still open at the cutoff.
- C9: `deck_status` keeps only the newest 40 friction rows per record, so the count is a lower bound and the rows carry no time.

C4 cannot split voided siblings from real outages, because both log the reason "Classifier unavailable" and a
row names no response or sibling call. It is kept as one row, named mixed.

## Recounting

Copy the store, then run each command from the copy. Nothing writes `~/.claude/pilot`. The copy holds command
text and item bodies, so it is never committed or pasted; remove it when done (`cd ~ && rm -rf "$T"`).

```bash
T=$(mktemp -d) && mkdir -p "$T/tests" && cp ~/.claude/pilot/{classifier.log,deck.json,handoff-trace.jsonl,wrapper.log} "$T"/ && cp ~/.claude/pilot/tests/ledger.jsonl "$T/tests/" && cd "$T"
```

Each prints `count minutes night`. C9 prints `count n/r n/r`, and X1 to X3 print a count.

C1
```bash
node -e 'const C="2026-12-03T12:00:00Z",N="2026-12-02T12:00:00Z",I=JSON.parse(require("fs").readFileSync("deck.json")).items.filter(i=>i.kind=="question"&&i.blocking).map(i=>[i.postedAt,(i.replies.find(r=>r.from=="user")??{}).repliedAt]).filter(([p,r])=>r&&r<=C);console.log(I.length,Math.round(I.reduce((s,[p,r])=>s+(Date.parse(r)-Date.parse(p))/6e4,0)),I.filter(([p,r])=>r>N).length)'
```

C2
```bash
node -e 'const C="2026-12-03T12:00:00Z",N="2026-12-02T12:00:00Z",I=JSON.parse(require("fs").readFileSync("deck.json")).items.filter(i=>i.resolvedBy=="deck"&&i.resolvedAt<=C),m=i=>(Date.parse(i.resolvedAt)-Date.parse(i.postedAt))/6e4;console.log(I.length,Math.round(I.reduce((s,i)=>s+m(i),0)),I.filter(i=>i.resolvedAt>N).length)'
```

C3
```bash
node -e 'const C=Date.parse("2026-12-03T12:00:00Z"),N=Date.parse("2026-12-02T12:00:00Z"),I=JSON.parse(require("fs").readFileSync("deck.json")).items.map(i=>[i,+new Date(i.idleNoted??i.crewWaitNoted)]).filter(([i,t])=>t<=C),w=([i,t])=>{const r=i.replies.map(r=>Date.parse(r.repliedAt)).filter(x=>x>t&&x<=C).sort((a,b)=>a-b)[0];return r?(r-t)/6e4:0};console.log(I.length,Math.round(I.reduce((s,x)=>s+w(x),0)),I.filter(([i,t])=>t>N).length)'
```

C4
```bash
node -e 'const C="2026-12-03T12:00:00Z",N="2026-12-02T12:00:00Z",V="no-verdict",L=require("fs").readFileSync("classifier.log","utf8").trim().split("\n").map(JSON.parse).filter(r=>r.verdict==V&&r.when<=C).sort((a,b)=>a.when<b.when?-1:1),p={};let m=0;for(const r of L){const t=Date.parse(r.when);if(t-p[r.agent]<=6e5)m+=(t-p[r.agent])/6e4;p[r.agent]=t}console.log(L.length,Math.round(m),L.filter(r=>r.when>N).length)'
```

C5
```bash
node -e 'const C="2026-12-03T12:00:00Z",N="2026-12-02T12:00:00Z",W=["integrate","land","lander","qa","sync"],L=require("fs").readFileSync("tests/ledger.jsonl","utf8").trim().split("\n").map(JSON.parse).filter(r=>W.includes(r.where)&&r.exit!==0&&r.at<=C);console.log(L.length,Math.round(L.reduce((s,r)=>s+r.minutes,0)),L.filter(r=>r.at>N).length)'
```

C6
```bash
node -e 'const C="2026-12-03T12:00:00Z",N="2026-12-02T12:00:00Z",fs=require("fs"),D=JSON.parse(fs.readFileSync("deck.json")).items,L=fs.readFileSync("handoff-trace.jsonl","utf8").trim().split("\n").map(JSON.parse).filter(h=>/^(failed|letgo)$/.test(h.step)&&h.at<=C),w=h=>{const i=D.find(i=>i.id==h.item);return i&&i.resolvedAt&&i.resolvedAt<=C?(Date.parse(i.resolvedAt)-Date.parse(h.at))/6e4:0};console.log(L.length,Math.round(L.reduce((s,h)=>s+w(h),0)),L.filter(h=>h.at>N).length)'
```

C7
```bash
node -e 'const C="2026-12-03T12:00:00Z",N="2026-12-02T12:00:00Z",L=require("fs").readFileSync("wrapper.log","utf8").split("\n").filter(l=>/^\d{4}-/.test(l)&&/deck did not answer|deck read failed|ECONNREFUSED/.test(l)).map(l=>l.slice(0,24)).filter(w=>w<=C);let m=0,p;for(const w of L){const t=Date.parse(w);if(t-p<=6e5)m+=(t-p)/6e4;p=t}console.log(L.length,Math.round(m),L.filter(w=>w>N).length)'
```

C8
```bash
node -e 'const C="2026-12-03T12:00:00Z",N="2026-12-02T12:00:00Z",V="refused",L=require("fs").readFileSync("classifier.log","utf8").trim().split("\n").map(JSON.parse).filter(r=>r.verdict==V&&r.when<=C).sort((a,b)=>a.when<b.when?-1:1),p={};let m=0;for(const r of L){const t=Date.parse(r.when);if(t-p[r.agent]<=6e5)m+=(t-p[r.agent])/6e4;p[r.agent]=t}console.log(L.length,Math.round(m),L.filter(r=>r.when>N).length)'
```

C9
```bash
node -e 'const C="2026-12-03T12:00:00Z",R=JSON.parse(require("fs").readFileSync("deck.json")).records.filter(r=>r.record.updatedAt<=C).flatMap(r=>r.record.friction??[]).filter(f=>/trailer/i.test(f.what)&&/clear/i.test(f.what));console.log(R.length,"n/r","n/r")'
```

## Counted and rejected

Kinds with at least 3 events that are not stoppers by §4, so the ranking leaves them out. The user keeps or drops each at A4.

| kind | count | why not a stopper | command |
| --- | --- | --- | --- |
| hand-off clear skipped (`mod: no clear`) | 127 | the session runs on uncleared; nothing waits | X1 |
| human gate waiting for sign-off (`gate1`, `gate2`) | 187 | a designed stop, the user's gate | X2 |
| implementer red run | 80 | red before green is the method | X3 |

X1
```bash
node -e 'const C="2026-12-03T12:00:00Z",L=require("fs").readFileSync("wrapper.log","utf8").split("\n").filter(l=>/^\d{4}-/.test(l)&&/ mod: no clear /.test(l)&&l.slice(0,24)<=C);console.log(L.length)'
```

X2
```bash
node -e 'const C="2026-12-03T12:00:00Z",I=JSON.parse(require("fs").readFileSync("deck.json")).items.filter(i=>/^gate[12]$/.test(i.kind)&&i.postedAt<=C);console.log(I.length)'
```

X3
```bash
node -e 'const C="2026-12-03T12:00:00Z",L=require("fs").readFileSync("tests/ledger.jsonl","utf8").trim().split("\n").map(JSON.parse).filter(r=>r.where=="implementer"&&r.exit!==0&&r.at<=C);console.log(L.length)'
```

Not counted, because the store does not record them:

- `pilot wait` exiting "not answering": the exit is in the session transcripts only. C7 is the nearest kind the store records.
- Stop-hook nags: the hook writes nothing to the store. Idle notices the deck records are C3.
- Whether a red landing was merged: the test ledger records the red run (C5), not the merge that followed it.
- Deck tool calls refused with a 400 (`deck.log`): the lines carry no timestamp, so no count can stop at the cutoff.

Ticketed items with no ledger row: `itm_243f654672af` and `itm_fc202cf9174b` (audit findings). No record ties
either one to a stop. S2 carries them as `ticketed`.
