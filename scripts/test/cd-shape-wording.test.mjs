/**
 * landing-keeps-worktrees S3 (spec 3, 4, 5; L5-L7): lint that no crew agent shows the
 * unsafe `cd <dir>;` shape.
 * The prose naming the safe shape is not pinned.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { read, flat } from './lib/area-file.mjs';

const CREW = [
  'pilot', 'pilot-co-pilot', 'pilot-implementer', 'pilot-qa', 'pilot-fundamentalist',
  'pilot-evidence-runner', 'pilot-architect', 'pilot-explorer', 'pilot-auditor', 'pilot-teacher',
  'pilot-problem-analyst', 'pilot-opportunity-analyst',
];

test('no crew agent shows `cd <dir>;` as an example', () => {
  for (const agent of CREW) {
    const text = flat(read(`agents/${agent}.md`));
    const shown = [...text.matchAll(/cd <dir>\s*;/g)].filter((m) => !text.slice(0, m.index).endsWith('never `'));
    // lint: `cd <dir>;` appears only after "never `", never as a shape to copy
    assert.equal(shown.length, 0, `agents/${agent}.md shows \`cd <dir>;\` as an example`);
  }
});
