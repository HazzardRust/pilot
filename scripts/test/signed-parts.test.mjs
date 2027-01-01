/** A signed name no current part carries, and what excuses it (picture-first spec 10; co-pilot-splits spec 4, 8). */
import './lib/fake-home.mjs';

import assert from 'node:assert/strict';
import { test } from 'node:test';

const { droppedParts, interfaceNames } = await import('../signed-parts.mjs');

/** `docs/design/rune-deck-ui/slices/S8.md` before 8b5c864a, its Interface and Behaviours as they were. */
const RUNE = `# S8 A thread reads whole, with its nav and Escape

Functions: F1, F3-F4

## Interface

\`\`\`
regions::thread::draw   // S1's draw signature
threadView(reads: DeckReads, query: { id, all }): { title, kindLine: { accent, state, kind, at, standing, owner },
  nav: { prev?, code?, next?, position? }, typeNote?, body: string, detail?: object, messages: Message[],
  resolution?: string, archived: bool } | null
Message = { by, at, text }   // text: markdown with ids turned into titles
\`\`\`

## Behaviours

1. \`the walk is the page's walk\` (test): \`threadView\` → \`nav.prev\`, \`nav.next\` and \`position\` equal \`renderThreadPage\`'s for open and \`all=1\`.
2. \`reading a thread clears its notice\` (test): \`threadView\` → via \`/api/view?screen=thread\`, a closed thread's notice is gone and one change announced.

## Done
`;
/** The section 8b5c864a added, word for word. */
const SEAM_CHANGE = `
## Seam change (co-pilot, 2026-11-20)

Additive, moving no spec line and no locked decision: Escape needs the owning deck's address and the kind line
its colour bucket.

\`\`\`
threadView(reads, query: { id, all }): { title, kindLine: { accent, state, tone, kind, at, standing?, owner },
  nav: { prev?: {id,title}, code?, run: string|null, next?: {id,title}, position? }, typeNote?, body: string,
  messages: Message[], resolution?: string, archived: bool } | null
seeThread(id, announce)   // the notice clear, called by /api/view?screen=thread in server-routes.mjs, so viewOf stays pure
\`\`\`

\`detail?\` is left out (no kind's detail as data yet); \`archived\` is always false until the archive is in
\`DeckReads\` (a later slice that draws archived threads fills it).
`;
const NO_DETAIL = RUNE.replace(' detail?: object,', '');
const S9 = '# S9 Later\n\n## Interface\n\n```\nlater(id)\n```\n';

const plan = (S8, more = {}, builtBy = ['S8', 'S8']) => ({
  architecture: `## 2. Spec\n\n### 2.2 Functions\n\n| # | Screen | Function | Seen | Built by |\n|---|---|---|---|---|\n| F1 | Thread | Go back | screen | ${builtBy[0]} |\n| F2 | Thread | Print | screen | left out: nobody prints |\n| F3 | Thread | Copy | screen | ${builtBy[1]} |\n\n## 8. Slices\n\n| Slice | Title |\n|---|---|\n| [S8](slices/S8.md) | Thread |\n| S9 | Later |\n`,
  slices: { S8, S9, ...more },
});
const signed = plan(RUNE);
const never = () => false;
/** The slice without `detail`, saying `line` about it. */
const saying = (line, text = NO_DETAIL) => text.replace('## Interface', `${line}\n\n## Interface`);
const dropped = (S8, more, answered = never) => droppedParts(signed, plan(S8, more), answered);

test('a name gone with no reason is refused', () => {
  assert.deepEqual(droppedParts(signed, signed, never), []);
  assert.deepEqual(dropped(NO_DETAIL), ['S8 dropped the interface name `detail`: build it as signed']);
  assert.deepEqual(dropped(RUNE.replace(/^2\. .*\n/m, '')), ['S8 dropped the behaviour `reading a thread clears its notice`: build it as signed']);
  assert.deepEqual(dropped(RUNE.replace('F1, F3-F4', 'F1, F4')), ['S8 dropped the function `F3`: build it as signed']);
  assert.deepEqual(droppedParts(signed, plan(RUNE, {}, ['S8', 'left out: hard']), never), ['S8 dropped the function `F3`: build it as signed'], 'left out in the plan alone');
});

test('what drops nothing is not refused', () => {
  const reworked = RUNE.replace('query: { id, all }', 'query: { all, id }').replace("// S1's draw signature", '// drawn, once').replace('detail?: object, messages: Message[],', 'messages: Message[], extra: { more(a), detail },').replaceAll('\n', '\r\n');
  assert.deepEqual(dropped(reworked), [], 'moved in the block, a comment reworded, a type changed, a name added');
  assert.deepEqual(droppedParts({ ...signed, slices: { S9 } }, signed, never), [], 'a slice added after signing');
});

test('an added seam-change section is refused', () => {
  assert.deepEqual(dropped(RUNE + SEAM_CHANGE), ['S8 has an added section "## Seam change (co-pilot, 2026-11-20)": edit the Interface block in place']);
  assert.deepEqual(dropped(NO_DETAIL), ['S8 dropped the interface name `detail`: build it as signed'], 'the same change in place');
  assert.deepEqual(droppedParts(plan(RUNE + SEAM_CHANGE), plan(RUNE + SEAM_CHANGE), never), [], 'one that was signed');
});

test('a rename needs no question', () => {
  const renamed = RUNE.replace('detail?', 'facts?');
  assert.deepEqual(dropped(saying('Renamed: `detail?` -> `facts`', renamed)), []);
  assert.deepEqual(dropped(saying('Renamed: the walk is the page\'s walk -> the walk matches', RUNE.replace("`the walk is the page's walk`", '`the walk matches`'))), []);
  assert.match(dropped(saying('Renamed: detail -> facts'))[0], /`detail` \("Renamed: detail -> facts": facts is in neither the Interface block nor the Behaviours\): build it as signed/);
  assert.match(dropped(saying('Renamed: detail -> body'))[0], /body already stands for body/, 'a signed name stands for itself');
  const two = saying('Renamed: detail -> facts\nRenamed: typeNote -> facts', renamed.replace(' typeNote?,', ''));
  assert.deepEqual(dropped(two).map((line) => /already stands for (\w+)/.exec(line)?.[1]), ['detail', 'typeNote']);
  assert.match(dropped(saying('```\nRenamed: detail -> facts\n```', renamed))[0], /`detail`: build/, 'a fenced line is an example');
});

const holding = (n, names, behaviours, functions) => `# ${n} Part\n\nFunctions: ${functions}\n\n## Interface\n\n\`\`\`\n${names}\n\`\`\`\n\n## Behaviours\n\n${behaviours.map((name, i) => `${i + 1}. \`${name}\` (run): seen.\n`).join('')}`;
/** A plan signed in two parts, `now` the slice files it has now. */
const TWO = { S1: holding('S1', 'save(draft)', ['a draft is saved', 'an empty draft says so'], 'F1'), S2: holding('S2', 'list(page): { rows }', ['the list opens a draft'], 'F2-F3') };
const two = (now) => droppedParts({ architecture: '', slices: TWO }, { architecture: '', slices: now }, never);
const JOINED = holding('S1', 'save(draft)\nlist(page): { rows }', ['a draft is saved', 'an empty draft says so', 'the list opens a draft'], 'F1-F3');

test('a join or a cut that loses nothing passes', () => {
  assert.deepEqual(two({ S1: JOINED }), [], 'S2 joined into S1');
  const cut = { S1: holding('S1', 'save(draft)', ['a draft is saved'], 'none, moved'), S2: TWO.S2, S3: holding('S3', 'empty()', ['an empty draft says so'], 'F1') };
  assert.deepEqual(two(cut), [], 'S1 cut into S1 and S3');
  assert.deepEqual(two({ ...cut, S1: cut.S1.replace('## Interface', 'Moved: an empty draft says so -> S3\nMoved: F1 -> S9\n\n## Interface') }), [], 'an old line is ignored');
});

test('a name in no current part is named', () => {
  assert.deepEqual(two({ S1: TWO.S1 }), [
    'S2 dropped the interface name `list`: build it as signed',
    'S2 dropped the interface name `rows`: build it as signed',
    'S2 dropped the behaviour `the list opens a draft`: build it as signed',
    'S2 dropped the function `F2`: build it as signed',
    'S2 dropped the function `F3`: build it as signed',
  ]);
  const prose = JOINED.replace('list(page): { rows }', 'list(page), all its rows');
  assert.deepEqual(two({ S1: prose }), ['S2 dropped the interface name `rows`: build it as signed'], 'a word of prose in another part');
});

test('a rename in a joined part stands for one signed name alone', () => {
  const renamed = (to) => two({ S1: JOINED.replace('save(draft)', to === 'store' ? 'store(draft)' : '').replace('## Interface', `Renamed: save -> ${to}\n\n## Interface`) });
  assert.deepEqual(renamed('store'), []);
  assert.match(renamed('list')[0], /^S1 dropped the interface name `save` .*list already stands for list/, "S2's own name, joined here");
  const block = (n, names, line = '') => `# ${n}\n\n${line}\n\n## Interface\n\n\`\`\`\n${names}\n\`\`\`\n`;
  const cut = (S1, S3) => droppedParts({ architecture: '', slices: { S1: block('S1', 'save(draft)\nload(key)') } }, { architecture: '', slices: { S1, S3 } }, never);
  assert.match(cut(block('S1', 'load(key)'), block('S3', 'load(draft)', 'Renamed: save -> load'))[0], /load already stands for load/, 'its own part had the name');
  assert.equal(cut(block('S1', 'store(draft)', 'Renamed: save -> store'), block('S3', 'store(key)', 'Renamed: load -> store')).length, 2, 'one new name for two');
  assert.deepEqual(cut(block('S1', 'load(key)'), block('S3', 'store(draft)', 'Renamed: save -> store')), [], 'renamed in the part it was cut into');
  assert.deepEqual(two({ S1: TWO.S1.replace('save(draft)', 'list(draft)').replace('## Interface', 'Renamed: save -> list\n\n## Interface'), S2: TWO.S2 }), [], 'a name another part was signed with and still carries');
});

test("only the user's own answer allows a cut", () => {
  const cut = saying('- Cut: `detail`, itm_0123456789ab');
  const asked = [];
  assert.deepEqual(dropped(cut, {}, (...by) => asked.push(by) > 0), []);
  assert.deepEqual(asked, [['itm_0123456789ab', 'detail']]);
  assert.match(dropped(cut)[0], /itm_0123456789ab is not a question on this ticket where the user picked "Drop it" over the recommended option, with `detail` in its title or body\): build it as signed/);
  assert.match(dropped(saying('Cut: detail'), {}, () => true)[0], /`detail`: build it as signed/, 'names no question');
});

test('the names of a block', () => {
  assert.deepEqual(interfaceNames(RUNE), ['regions', 'thread', 'threadView', 'reads', 'DeckReads', 'query', 'id', 'all', 'title', 'kindLine', 'accent', 'state', 'kind', 'at', 'standing', 'owner', 'nav', 'prev', 'code', 'next', 'position', 'typeNote', 'body', 'detail', 'messages', 'resolution', 'archived', 'by', 'text']);
  assert.deepEqual(interfaceNames('## Interface\n\n```py\n/* a, b */ def run(path: str, size: int)  # c, d\nscripts/run.mjs: { number, session-id: x }\n```\n'), ['run', 'path', 'size', 'number', 'session-id', 'x']);
  assert.deepEqual(interfaceNames('# S1\n'), []);
  assert.deepEqual(interfaceNames('## Interface\n\n```\npilot look snap --no-open --at <s>, or [--json]\nPOST /reply, GET /api/view?screen=x\nscripts/run.mjs <dir>/slices a / b\n```\n'), ['--no-open', '--at', '--json', '/reply', '/api/view'], 'flags and routes, no path');
});

test('a flag or a route gone from the block is refused', () => {
  const block = (line) => plan(`# S8 Look\n\n## Interface\n\n\`\`\`\n${line}\n\`\`\`\n`);
  const gaps = (line) => droppedParts(block('pilot look snap --at <s> --realtime\nGET /api/view'), block(line), never);
  assert.deepEqual(gaps('GET /api/view\npilot look snap --realtime --at <s>'), []);
  assert.deepEqual(gaps('pilot look snap --at <s>, realtime\nGET /api/views'), ['S8 dropped the interface name `--realtime`: build it as signed', 'S8 dropped the interface name `/api/view`: build it as signed']);
  const routes = (line) => droppedParts(block('GET /thread/<id>, POST /thread/<id>/close, PUT /media/:owner/{file}'), block(line), never);
  assert.deepEqual(routes('GET /thread/<id>, PUT /media/:owner'), ['S8 dropped the interface name `/thread/<id>/close`: build it as signed', 'S8 dropped the interface name `/media/:owner/{file}`: build it as signed']);
});
