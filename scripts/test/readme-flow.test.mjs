// The README's `## How it fits together` graph (readme-flow S1, readme-graph-deck S1): no
// subcommand is a node, and every edge says what flows, so the
// picture cannot fall out of date without a red test. It reads names and labels, never positions or node ids.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), 'utf8');

const ARROW = String.raw`(?:-->|-\.->|==>|---)`;
const NODE = /(\w+)\s*[[({]+\s*"([^"]*)"/g;
const EDGE = new RegExp(
  String.raw`^\s*(\w+)\b[^-=.]*?\s*(?:(?:--|-\.|==)\s*"([^"]*)"\s*)?${ARROW}\s*(?:\|\s*"?([^"|]*)"?\s*\|)?\s*(\w+)`,
);

// The text under '## How it fits together', up to the next heading.
const section = (readme) => readme.split(/^## How it fits together\s*$/m)[1]?.split(/^## /m)[0] ?? '';

// Parses the first mermaid fence under '## How it fits together' into node labels and labelled edges
// between them; throws if the section has no such fence.
function readFlow(readme) {
  // The `---` front matter, which sets the diagram's wrapping width, is config, not an edge.
  const fence = /^```mermaid\s*\n(?:---\r?\n[\s\S]*?\r?\n---\r?\n)?([\s\S]*?)^```/m.exec(section(readme))?.[1];
  if (fence === undefined) throw new Error('no mermaid fence under "## How it fits together"');
  const labels = new Map();
  // A subgraph title is not a node.
  for (const [, id, label] of fence.replace(/^\s*subgraph.*$/gm, '').matchAll(NODE)) labels.set(id, label.replace(/`/g, '').trim());
  const name = (id) => labels.get(id) ?? id;
  const edges = [];
  for (const line of fence.split('\n')) {
    const bare = line.replace(NODE, '$1');
    const m = EDGE.exec(bare);
    if (!m) {
      if (new RegExp(ARROW).test(bare.replace(/\|[^|]*\|/g, ''))) throw new Error(`cannot parse edge: ${line.trim()}`);
      continue;
    }
    if (new RegExp(ARROW).test(bare.slice(m.index + m[0].length))) throw new Error(`more than one arrow on a line: ${line.trim()}`);
    edges.push({ from: name(m[1]), to: name(m[4]), label: (m[2] ?? m[3] ?? '').trim() });
  }
  return { nodes: [...labels.values()], edges };
}

// The numbered steps between the section's paragraph and its mermaid fence (readme-pitch S3, spec 5),
// each a whole line.

const AGENT_FILES = fs.readdirSync(path.join(ROOT, 'agents')).filter((f) => f.endsWith('.md'));
const flow = () => readFlow(read('README.md'));
// A label's words: agent types (`pilot:pilot-qa`) and command words, split on anything else.
const words = (label) => label.split(/[^\w:/-]+/).filter(Boolean);

// lint: every agent file is drawn in the README graph
test('every agent file is a node', () => {
  const { nodes } = flow();
  const drawn = new Set(nodes.flatMap(words));
  const agents = AGENT_FILES.map((f) => `pilot:${f.slice(0, -3)}`);
  assert.ok(agents.length > 0);
  assert.deepEqual(agents.filter((a) => !drawn.has(a)), []);
});

test('a fence is required', () => {
  assert.throws(() => readFlow('# x\n\n## How it fits together\n\nNo graph.\n\n## Next\n\n```mermaid\nflowchart LR\n```\n'));
  assert.throws(() => readFlow('# x\n\n```mermaid\nflowchart LR\n```\n'));
  const fenced = (body) => `## How it fits together

\`\`\`mermaid
flowchart LR
${body}
\`\`\`
`;
  assert.throws(() => readFlow(fenced('  a["A"] -->|"x"| b["B"] -->|"y"| c["C"]')), /more than one arrow/);
  assert.throws(() => readFlow(fenced('  a["A"] --> ')), /cannot parse/);
  // The parser itself: an unlabelled edge is read as one, with an empty label.
  const { nodes, edges } = readFlow('## How it fits together\n\n```mermaid\nflowchart LR\n  a["A"] -->|"x"| b["B"]\n  b --> a\n```\n');
  assert.deepEqual(nodes, ['A', 'B']);
  assert.deepEqual(edges, [{ from: 'A', to: 'B', label: 'x' }, { from: 'B', to: 'A', label: '' }]);
});

// lint: every ## heading is in the contents list and every contents anchor resolves
test('the contents list names the heading', () => {
  const readme = read('README.md');
  const intro = readme.split(/^## /m)[0];
  const headings = [...readme.matchAll(/^## (.+?)\s*$/gm)].map((m) => m[1]);
  assert.ok(headings.includes('How it fits together'));
  const slug = (h) => h.toLowerCase().replace(/[^\w\s-]/g, '').replace(/\s/g, '-');
  assert.deepEqual(headings.filter((h) => !intro.includes(`](#${slug(h)})`)), []);
  const anchors = headings.map(slug);
  assert.deepEqual([...intro.matchAll(/\]\(#([^)]+)\)/g)].map((m) => m[1]).filter((a) => !anchors.includes(a)), []);
});
