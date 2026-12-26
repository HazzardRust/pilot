/**
 * S9 of the deck-workspace run pins four rules the pilot's own files either stated
 * wrongly or never stated at all. Each one is a habit that cost a real run:
 *
 * - The interview asked strictly one question at a time even where the answers had
 *   nothing to do with each other, so a frontier of five independent decisions took
 *   five round trips through a human who was willing to answer all five at once.
 * - An explorer's diagnosis was taken as a verdict. Its timeout theory was wrong and
 *   one `grep` of the transcript settled it, after the fix had been designed around it.
 * - Briefs named worktrees after the repository, so three runs of one repository gave
 *   the deck three tabs with the same label.
 * - Slices had no canonical address, so "the second slice" meant whichever artefact
 *   the reader had open.
 *
 * What stays are the forbidden-pattern scans (no unconditional one-at-a-time rule, no
 * prose hand-off file, no browser-bound walkthrough, no restated code rule), each
 * marked `// lint:`, and the hook output the guard prints. A required phrase is not
 * a test target (ADR 0180).
 */
import './lib/fake-home.mjs';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';

import { runHook } from './lib/run-hook.mjs';

// --- run-record S3: the hand-off without prose ------------------------------

/**
 * The pilot's own notice, as the guard prints it: `post-tool.js` run on a pilot's
 * payload (no `agent_id`) at 260,000 tokens, its status line's snapshot saying so,
 * with a deck holding work for its directory. The notice is cut from the printed
 * context from "SYSTEM NOTICE: you are at" to the first "Said once." after it,
 * since the other lanes may add their own. Run once and shared.
 */
let printed;
const pilotNotice = () => {
  printed ??= runHook('hooks/post-tool.js', (home) => {
    const cwd = path.join(home, 'repo');
    return {
      input: { hook_event_name: 'PostToolUse', session_id: 'sess-pilot', cwd, tool_name: 'Bash' },
      runs: [cwd],
      items: [{ id: 'itm_fixture', kind: 'question', title: 'work on the deck', repo: cwd }],
      files: {
        '.claude/context-usage-state.json': JSON.stringify({
          ctx: 26, session_id: 'sess-pilot', decks: { 'sess-pilot': { dir: cwd, ctx: 26, tokens: 260000 } },
        }),
      },
    };
  }).then((out) => /SYSTEM NOTICE: you are at[\s\S]*?Said once\./.exec(out?.hookSpecificOutput?.additionalContext ?? '')?.[0]);
  return printed;
};

test("the pilot's context notice is what the guard prints", async () => {
  const notice = await pilotNotice();
  assert.ok(notice, 'the guard printed no notice for a pilot at its hard mark');
  assert.ok(/`pilot handoff`/.test(notice) && !/`wip:`/.test(notice), "the notice printed is not the pilot's own");
});

// --- independence S4: the rules S3 made code ----------------------------
