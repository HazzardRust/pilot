#!/usr/bin/env node
// Read-only: per agent type, cache cost today vs every write on the 1-hour lifetime.
// usage: node ttl-sum.mjs <calls-YYYY-MM.jsonl>... <prices.json>
import { createReadStream, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const args = process.argv.slice(2);
const pricesPath = args.pop();
const files = args;
if (!pricesPath || !pricesPath.endsWith('.json') || files.length === 0) {
  console.error('usage: node ttl-sum.mjs <calls-YYYY-MM.jsonl>... <prices.json>');
  process.exit(2);
}
const models = JSON.parse(readFileSync(pricesPath, 'utf8')).models;
const price = (m) => models[m] ?? models['claude-opus-5-5'];

const byAgent = new Map();
for (const f of files) {
  for await (const line of createInterface({ input: createReadStream(f) })) {
    if (!line.trim()) continue;
    let r;
    try { r = JSON.parse(line); } catch { continue; }
    if (r.subagent !== true || !r.agentId) continue;
    if (!byAgent.has(r.agentId)) byAgent.set(r.agentId, []);
    byAgent.get(r.agentId).push(r);
  }
}

const rows = new Map();
for (const calls of byAgent.values()) {
  const type = (calls[0].agentType ?? 'unknown').replace(/^pilot:/, '');
  const t = rows.get(type) ?? rows.set(type, { agents: 0, calls: 0, g5: 0, g60: 0, w1h: 0, avoided: 0, today: 0, hour: 0, other: 0 }).get(type);
  t.agents++;
  calls.sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
  let prev = null;
  for (const c of calls) {
    const p = price(c.model);
    const W5 = c.cacheWrite5m ?? 0, W1 = c.cacheWrite1h ?? 0, R = c.cacheRead ?? 0;
    const W = W5 + W1;
    let moved = 0;
    if (prev) {
      const gap = (Date.parse(c.ts) - Date.parse(prev.ts)) / 60000;
      if (gap > 60) t.g60++;
      else if (gap >= 5) {
        t.g5++;
        const prefix = (prev.cacheRead ?? 0) + (prev.cacheWrite5m ?? 0) + (prev.cacheWrite1h ?? 0) + (prev.input ?? 0);
        moved = Math.max(0, Math.min(W, prefix - R));
      }
    }
    const u = p.input / 1e6;
    t.calls++;
    t.w1h += W1;
    t.avoided += moved;
    const today = (1.25 * W5 + 2 * W1 + 0.1 * R) * u;
    t.today += today;
    t.hour += (2 * (W - moved) + 0.1 * (R + moved)) * u;
    t.other += ((c.input ?? 0) * p.input + (c.output ?? 0) * p.output) / 1e6;
    prev = c;
  }
}

const pct = (x) => `${x >= 0 ? '+' : ''}${Math.round(x * 100)}%`;
const d = (n) => `$${n.toFixed(2)}`;
console.log('| agent | agents | calls | gaps 5-60m | gaps >60m | 1h writes | rewrite avoided Mtok | cache $ today | cache $ 1h | delta cache | delta of agent total |');
console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
for (const [type, t] of [...rows].sort((a, b) => b[1].today - a[1].today)) {
  const total = t.other + t.today;
  console.log(`| ${type} | ${t.agents} | ${t.calls} | ${t.g5} | ${t.g60} | ${(t.w1h / 1e6).toFixed(2)}M | ${(t.avoided / 1e6).toFixed(1)} | ${d(t.today)} | ${d(t.hour)} | ${pct(t.today ? (t.hour - t.today) / t.today : 0)} | ${pct(total ? (t.hour - t.today) / total : 0)} |`);
}
