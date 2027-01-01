/**
 * The test deck of `parity.rs`: seeds a running scratch deck's store with a thread of every kind and state, and prints
 * one line, `{ missing, views: [{ name, rune }] }`: `rune` the query of a view both clients are asked for, `missing`
 * each kind and ticket state `deck/items.mjs` exports that no seeded thread has. Then, for each view's name on a line of stdin, that
 * page as the deck serves it now, as one line of json, with the times its own script writes. Those are read at the
 * moment of seeding, and ages sit half an hour from any change of words, so two runs draw the same page.
 * Never the user's store: `dir` and `url` are required.
 *
 *   node fixture.mjs <dir> <url>
 */
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const [dir, url] = process.argv.slice(2);
if (!dir || !url) {
  console.error('usage: node fixture.mjs <dir> <url>');
  process.exit(2);
}
// Before the store loads, so every read and write lands in the scratch dir.
process.env.PILOT_DECK_DIR = dir;

const items = await import('../../../items.mjs');
const { readDeck, writeDeck } = await import('../../../store-core.mjs');
const { registerRun, setSlices } = await import('../../../store-runs.mjs');
const { archiveOld } = await import('../../../store-archive.mjs');
const { ingest } = await import('../../../media-store.mjs');
const time = await import('../../../ui/js/time.mjs');

const MAPS = path.resolve('C:/work/harbour-maps');
const SEEDS = path.resolve('C:/work/seed-library');
const ENDED = path.resolve('C:/work/tide-clock');
const HOUR = 60;
const seeded = Date.now();
const ago = (hours) => new Date(seeded - (hours * HOUR + 30) * 60000).toISOString();
// "now" and "Today" for as long as the test runs: a moment ahead reads as now.
const now = new Date(Math.min(seeded + 10 * 60000, new Date(seeded).setHours(23, 59, 59))).toISOString();

const made = [];
const post = (name, kind, title, hours, more = {}) => {
  const id = `itm_${(made.length + 1).toString(16).padStart(12, '0')}`;
  const item = { id, kind, title, body: `The ${name} thread's own words.`, repo: MAPS, author: 'pilot:pilot', postedAt: ago(hours), replies: [], ...more };
  made.push({ name, item });
  return item;
};
const said = (from, text, hours, more = {}) => ({ from, text, repliedAt: ago(hours), ...more });

const tide = post('ticket', 'ticket', 'Tide times on the chart', 40, {
  state: 'yellow',
  body: '> show me the tides\n\n1. High and low water show for each harbour. *Look: one harbour, light and dark.*\n2. Times follow the harbour clock. *A test.*',
});
const offline = post('ticket-red', 'ticket', 'Offline maps', 50, { state: 'red' });
post('ticket-small', 'ticket', 'Louder harbour labels', 60, { state: 'small', startsAfter: [tide.id] });
const swaps = post('ticket-green', 'ticket', 'Seed swaps', 30, { state: 'green', repo: SEEDS });

post('question', 'question', 'Which clock should tide times use?', 2, {
  ticket: tide.id, options: ["The phone's", "The harbour's"], recommended: "The harbour's", blocking: true,
  author: 'pilot:pilot-architect',
  body: "A boat can cross into another time zone. **The harbour's** clock matches the printed tables.\n\n## What each costs\n\n| Choice | Room |\n|---|---|\n| The phone's | 2.1 GB |\n\n- Red buoys flash\n\n```\nnode chart.mjs\n```\n",
  replies: [said('user', 'What does it cost to draw?', 1, { deliveredAt: ago(1), deliveredTo: ['pilot'] }), said('pilot', 'One line per harbour.', 1)],
});
post('question-open', 'question', 'What should a buoy be called?', 3);
const media = post('question-media', 'question', 'Is this pan smooth enough?', 4, { options: ['Yes', 'No'] });
post('question-sent', 'question', 'Should the chart zoom by itself?', 5, { options: ['Always', 'Never'], replies: [said('user', 'Never', 1, { choice: 'Never' })] });
post('question-closed', 'question', 'Which map colours?', 6, { options: ['Blue', 'Grey'], replies: [said('user', 'Blue', 5)], resolvedAt: now, resolution: 'Blue, as the printed charts.', notice: true });
post('signoff', 'signoff', 'Agree the harbour names', 7, { options: ['Not yet'], sha: 'c1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6a7b8c9d0' });
post('gate1', 'gate1', 'Gate 1: Tide times on the chart', 8, {
  ticket: tide.id, artefact: 'docs/design/tide-times/architecture.md', sha: 'a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6a7b8c9d0', planVersion: 2,
  locked: 4, slices: 'S1 → S2, S3', sliceCount: 3, branch: 'design/tide-times', surface: true,
});
const walk = post('walkthrough', 'walkthrough', 'Walk through tide times', 9, {
  ticket: tide.id, dir: MAPS, url: 'http://127.0.0.1:3000/chart', shell: 'bash', login: 'none needed', author: 'pilot:pilot-qa',
  screens: ['Open the chart at http://127.0.0.1:3000/chart', 'Run `node chart.mjs`, then press a harbour: its next high water shows'],
});
post('gate2', 'gate2', 'Gate 2: Tide times on the chart', 10, {
  ticket: tide.id, pr: 'https://github.com/example/harbour-maps/pull/12', sha: 'b1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6a7b8c9d0', walkthrough: walk.id, checks: 'gate green',
});
post('audit', 'audit', 'What makes this repository slow', 11, { options: ['none'], author: 'pilot:pilot-auditor' });
const lesson = post('lesson', 'lesson', 'Why the harbour clock', 12, { options: ['I see'], author: 'pilot:pilot-teacher' });
lesson.body = `Teaches ${made.find((each) => each.name === 'question').item.id}: whose clock a tide follows.`;
post('steps', 'steps', 'Human steps: seed swaps', 13, { repo: SEEDS, ticket: swaps.id, steps: [{ text: 'Turn on email in the dashboard' }, { text: 'Run `node seed.mjs`', done: ago(12) }] });
post('crew-handoff', 'crew-handoff', 'Implementer handing off', 14, { ticket: tide.id, crewWaitNoted: ago(13), options: ['Handoff failed'], author: 'pilot:pilot-implementer' });
post('handoff', 'handoff', 'Next run: Offline maps', 15, { next: offline.id, options: ['Handoff failed'] });
post('handoff-failed', 'handoff', 'Next run: Seed swaps', 16, { repo: SEEDS, next: swaps.id, options: ['Handoff failed'], replies: [said('user', 'Handoff failed', 15, { choice: 'Handoff failed', pickedUpAt: ago(14) })] });
post('user', 'user', 'Can the chart show wrecks?', 17, { author: undefined });
post('unknown', 'postcard', 'A kind this deck does not know', 18);
post('report', 'report', 'Closing report: Harbour search', 25, { ticket: tide.id });
post('ended', 'question', 'Should the clock tick aloud?', 19, { repo: ENDED });
post('archived', 'question', 'Should the chart name every rock?', 70 * 24, { replies: [said('user', 'No', 69 * 24)], resolvedAt: ago(69 * 24), resolution: 'Only the rocks a boat can hit.' });
post('ticket-closed', 'ticket', 'Harbour search', 28, { state: 'closed', resolvedAt: now, resolution: 'Landed.' });
// A second in its queue, so both have an arrow to press.
post('ticket-red-next', 'ticket', 'Rounder harbour dots', 61, { state: 'red' });
// Its screenshots stopped half way; `walkthrough` still has them to ask for. One taking them has a form nobody can
// post, its button off, which `parity.rs` would read as a route Rune lacks.
post('walkthrough-unfinished', 'walkthrough', 'Walk through the rocks', 21, { pictures: { startedAt: ago(20) } });
post('reminder', 'reminder', 'Check that tide times still match the tables', 20, { author: undefined, body: 'Why: the tables change each year.', when: { days: 3 }, finished: [] });

const wav = Buffer.alloc(44 + 8000, 128);
wav.write('RIFF', 0, 'latin1');
wav.writeUInt32LE(36 + 8000, 4);
wav.write('WAVEfmt ', 8, 'latin1');
[[16, 16, 4], [20, 1, 2], [22, 1, 2], [24, 8000, 4], [28, 8000, 4], [32, 1, 2], [34, 8, 2], [40, 8000, 4]].forEach(([at, value, size]) => wav.writeUIntLE(value, at, size));
wav.write('data', 36, 'latin1');
const tone = path.join(dir, 'foghorn.wav');
fs.writeFileSync(tone, wav);

const deck = readDeck();
deck.items.push(...made.map(({ item }) => item));
writeDeck(deck);
media.files = [
  await ingest(media.id, { path: path.resolve(import.meta.dirname, '../../assets/icon.png'), name: 'chart.png' }, 'user'),
  await ingest(media.id, { path: tone, name: 'foghorn.wav' }, 'user'),
];
const stored = readDeck();
stored.items.find((item) => item.id === media.id).files = media.files;
writeDeck(stored);
archiveOld();

// Two live sessions, so the Overview is the Overview (`landingFor`); this process's parent outlives the test.
const run = registerRun({ repo: MAPS, pid: process.ppid, session: 'parity-maps' });
setSlices(run.id, [{ slice: 'S1 one harbour', state: 'merged' }, { slice: 'S2 every harbour', state: 'building', after: ['S1 one harbour'] }], 'tide times', { slug: 'tide-times', ticket: tide.id, note: 'S2 is being built' });
registerRun({ repo: SEEDS, pid: process.ppid, session: 'parity-seeds' });
// What the deck stamped itself, moved off "now", which Rune would soon read as a minute.
const begun = readDeck();
for (const each of begun.runs) each.startedAt = ago(1);
for (const each of begun.items) if (each.kind === items.KIND_CHAT) each.postedAt = ago(20);
writeDeck(begun);

const kinds = Object.entries(items).filter(([name]) => name.startsWith('KIND_')).map(([, kind]) => kind);
const held = readDeck().items;
const states = held.filter((item) => item.kind === items.KIND_TICKET).map(items.stateOf);
const missing = [
  ...kinds.filter((kind) => !held.some((item) => item.kind === kind)),
  ...items.TICKET_STATES.filter((state) => !states.includes(state)).map((state) => `ticket, state ${state}`),
];
const chat = held.find((item) => item.kind === items.KIND_CHAT);
const thread = (name, id) => ({ name, web: `/thread/${id}`, rune: { screen: 'thread', id } });
const views = [
  { name: 'home', web: '/', rune: { screen: 'home' } },
  { name: 'home-all', web: '/?all=1', rune: { screen: 'home', all: true } },
  { name: 'deck', web: `/?run=${encodeURIComponent(MAPS)}`, rune: { screen: 'home', run: MAPS } },
  { name: 'deck-ended', web: `/?run=${encodeURIComponent(ENDED)}`, rune: { screen: 'home', run: ENDED } },
  { name: 'items', web: '/items', rune: { screen: 'items' } },
  ...(chat ? [thread('chat', chat.id)] : []),
  ...made.map(({ name, item }) => thread(name, item.id)),
];

/** `html` with each `<time>` in the words the page's own script gives it. */
const timed = (html) => {
  const times = [...html.matchAll(/<time([^>]*)>([^<]*)<\/time>/g)].map(([tag, attributes, textContent]) => {
    const attribute = (name) => attributes.match(new RegExp(`${name}="([^"]*)"`))?.[1];
    return { tag, textContent, dataset: { calendar: attribute('data-calendar') }, getAttribute: attribute };
  });
  const clock = Date.now;
  Date.now = () => seeded;
  time.install({ document: { querySelectorAll: () => times }, setInterval: () => {} });
  Date.now = clock;
  return times.reduce((page, each) => page.replace(each.tag, () => each.textContent), html);
};
const secret = fs.readFileSync(path.join(dir, 'deck.secret'), 'utf8').trim();
console.log(JSON.stringify({ missing, views: views.map(({ name, rune }) => ({ name, rune })) }));
for await (const asked of readline.createInterface({ input: process.stdin })) {
  const { web } = views.find(({ name }) => name === asked);
  const answer = await fetch(`${url}${web}`, { headers: { Authorization: `Bearer ${secret}` } });
  if (answer.status !== 200) throw new Error(`${web} answered ${answer.status}`);
  console.log(JSON.stringify(timed(await answer.text())));
}
