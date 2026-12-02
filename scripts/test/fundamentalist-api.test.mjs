/**
 * api-design-skill S2 (spec 5, 7; L4-L6, L8, A7, A8): lint that the fundamentalist walks a
 * feature one API surface at a time. It preloads `api-design`; `## The API walk` sits between
 * the decisions and the subtraction pass, maps the surfaces (and a missing or needless API),
 * orders the passes per surface with the internal group last, and writes one line when the
 * brief has no diff; report item 1 carries the surface table and item 4 a surface column.
 * The sentences around those structural words are not pinned.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { fieldOf, flat, read, sectionOf } from './lib/area-file.mjs';

const source = read('agents/pilot-fundamentalist.md');

const walk = () => {
  const section = sectionOf(source, 'The API walk');
  assert.ok(section, 'agents/pilot-fundamentalist.md has no "## The API walk" section');
  return flat(section);
};

/** The text of one numbered Report item, as one line. */
function reportItem(n) {
  const report = sectionOf(source, 'Report');
  assert.ok(report, 'agents/pilot-fundamentalist.md has no "## Report" section');
  const match = new RegExp(`\\n\\s*${n}\\.\\s([\\s\\S]*?)(?=\\n\\s*${n + 1}\\.\\s|$)`).exec(report);
  assert.ok(match, `the Report has no item ${n}`);
  return flat(match[1]);
}

test('the fundamentalist preloads api-design', () => {
  const skills = (fieldOf(source, 'skills') ?? '').replace(/[[\]]/g, '').split(',').map((s) => s.trim());
  assert.ok(skills.includes('codebase-design'), 'skills: no longer lists codebase-design');
  assert.ok(skills.includes('api-design'), 'skills: does not list api-design');
});

test('the API walk sits between decisions and subtraction', () => {
  const decisions = source.indexOf('\n## The decisions pass\n');
  const at = source.indexOf('\n## The API walk\n');
  const subtraction = source.indexOf('\n## The subtraction pass');
  assert.ok(at !== -1, 'agents/pilot-fundamentalist.md has no "## The API walk" heading');
  assert.ok(decisions !== -1, 'agents/pilot-fundamentalist.md has no "## The decisions pass" heading');
  assert.ok(decisions < at, 'the API walk must follow the decisions pass');
  assert.ok(at < subtraction, 'the API walk must precede the subtraction pass');
  const text = walk();
  assert.match(text, /surface map/, 'the walk never asks for the surface map');
  assert.match(text, /whole surface/, 'the walk never reads a surface against the whole surface it belongs to');
  assert.match(text, /\bper surface\b|\bone surface at a time\b/, 'the walk never orders the passes per surface');
  assert.match(text, /\binternal group last\b/,'the walk never puts the internal group last');
});

test('a missing or needless API is mapped', () => {
  const text = walk();
  assert.match(text, /\bneeded and lacks\b/, 'the walk never maps an API the diff needed and lacks');
  assert.match(text, /\bdid not need\b/, 'the walk never maps an API the diff added and did not need');
});

test('item 1 carries the surface table', () => {
  const item = reportItem(1);
  const decisions = item.indexOf('decisions table');
  const surface = item.indexOf('surface table');
  assert.ok(decisions !== -1, 'item 1 never names the decisions table');
  assert.ok(surface !== -1, 'item 1 never names the surface table');
  assert.ok(decisions < surface, 'the surface table must follow the decisions table');
  assert.ok(surface < item.indexOf('strongest argument'), 'the surface table must come before the strongest argument');
});

test('every finding names its surface', () => {
  const item = reportItem(4);
  // lint: the findings table's column list opens with the surface column
  assert.match(item, /findings table: surface \([^)]*`internal`\)/, 'the findings table has no surface column taking a surface or `internal`');
});

test('an audit brief gets no surfaces', () => {
  assert.ok(walk().includes('no diff, no API walk'), 'the walk never writes "no diff, no API walk" for a brief with no diff');
});
