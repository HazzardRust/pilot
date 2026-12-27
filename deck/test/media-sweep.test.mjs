/**
 * deck-media S8 (spec 8, 12; L5, A3, A4): at a ticket's close the media sweep keeps only the files its Gate 2 shows, keeps
 * them 90 days, and deletes an upload never sent after 24 h. Each test stands up a store of its own (`tempDeck`), and the
 * files are taken in by S1's `ingest`, so the layout under test is the one the deck writes.
 */

import './no-open.mjs';

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';

import { closeLanded } from '../closing-report.mjs';
import { KIND_GATE2, SIGN_OFF } from '../items.mjs';
import { sweepMedia } from '../media-sweep.mjs';
import { descriptorsFor, ingest, openMedia } from '../media-store.mjs';
import { callTool } from '../server-tools.mjs';
import { archiveOld } from '../store-archive.mjs';
import { openRows } from '../store-rows.mjs';
import { addReply, listItems, postItem, registerRun, setSlices, settleLanding, storeDir } from '../store.mjs';
import { postStored, tempDeck, withTicket } from '../testUtils.mjs';

const PNG = fs.readFileSync(path.join(import.meta.dirname, '..', 'rune', 'assets', 'icon.png'));
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const take = (owner, name) => ingest(owner, { bytes: Readable.from([PNG]), length: PNG.length, name }, 'user');

/** A closed ticket with four files: two shown on its gate2 (one in each of two replies), two shown nowhere. */
async function closedTicket(closedAt) {
  const ticket = postStored({ kind: 'ticket', title: 'Pictures', body: 'A ticket.', resolvedAt: new Date(closedAt).toISOString() });
  const files = [];
  for (const name of ['a.png', 'b.png', 'c.png', 'd.png']) files.push(await take(ticket.id, name));
  const at = new Date(closedAt - HOUR).toISOString();
  postStored({
    kind: 'gate2', title: 'Gate 2', body: 'Look.', ticket: ticket.id, resolvedAt: at,
    replies: [{ from: 'pilot', text: 'the page', repliedAt: at, files: [files[0]] }, { from: 'user', text: '', repliedAt: at, files: [files[1]] }],
  });
  return { ticket, files };
}

const onDisk = (dir, owner) => {
  const folder = path.join(dir, 'media', owner);
  return fs.existsSync(folder) ? fs.readdirSync(folder).sort() : null;
};
const fileOf = (file) => file.url.split('/').at(-1);

test('four files, two on the gate2, two remain', async (t) => {
  const dir = tempDeck(t);
  const now = Date.now();
  const { ticket, files } = await closedTicket(now - HOUR);

  const swept = sweepMedia(listItems(), now, dir);

  const named = (list) => list.filter((entry) => /\.png$/.test(entry)).sort();
  assert.deepEqual(named(swept.kept), [files[0], files[1]].map((file) => `${ticket.id}/${fileOf(file)}`).sort());
  assert.deepEqual(named(swept.deleted), [files[2], files[3]].map((file) => `${ticket.id}/${fileOf(file)}`).sort());
  assert.deepEqual(swept.skipped, []);
  const left = onDisk(dir, ticket.id);
  assert.deepEqual(left.filter((name) => name.endsWith('.png')), [fileOf(files[0]), fileOf(files[1])].sort());
  assert.equal(left.some((name) => name.startsWith(files[2].id) || name.startsWith(files[3].id)), false, 'the sidecars go with their files');
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'media', ticket.id, 'kept.json'), 'utf8')).closedAt, new Date(now - HOUR).toISOString());

  // Safe to run twice: a second pass deletes nothing more.
  assert.deepEqual(sweepMedia(listItems(), now + HOUR, dir).deleted, []);
  assert.deepEqual(onDisk(dir, ticket.id), left);
});

test('kept media expires at 90 days', async (t) => {
  const dir = tempDeck(t);
  const closedAt = Date.now() - HOUR;
  const { ticket, files } = await closedTicket(closedAt);
  sweepMedia(listItems(), closedAt + HOUR, dir);

  sweepMedia(listItems(), closedAt + 89 * DAY, dir);
  assert.deepEqual(onDisk(dir, ticket.id).filter((name) => name.endsWith('.png')), [fileOf(files[0]), fileOf(files[1])].sort(), 'at 89 days the kept files stay');

  const swept = sweepMedia(listItems(), closedAt + 91 * DAY, dir);
  assert.equal(onDisk(dir, ticket.id), null, "at 91 days the owner's folder is gone");
  assert.ok(swept.deleted.includes(`${ticket.id}/${fileOf(files[0])}`));
});

test('an unsent upload goes after 24 h', async (t) => {
  const dir = tempDeck(t);
  const thread = postStored({ kind: 'question', title: 'Open', body: 'Still open.' });
  const [old, fresh, sent] = [await take(thread.id, 'old.png'), await take(thread.id, 'fresh.png'), await take(thread.id, 'sent.png')];
  postStored({ kind: 'question', title: 'Shows one', body: 'x', replies: [{ from: 'user', text: '', repliedAt: new Date().toISOString(), files: [sent] }] });
  const folder = path.join(dir, 'media', thread.id);
  const now = Date.now();
  const age = (name, ms) => fs.utimesSync(path.join(folder, name), new Date(now - ms), new Date(now - ms));
  for (const name of fs.readdirSync(folder)) age(name, name.startsWith(fresh.id) ? HOUR : 25 * HOUR);
  // A half upload a crashed process left, and a sidecar whose file never landed (E7, E19).
  fs.writeFileSync(path.join(folder, 'med_aaaaaaaaaaaa.part'), 'half');
  age('med_aaaaaaaaaaaa.part', 10 * 1000 + (now - performance.timeOrigin));
  fs.writeFileSync(path.join(folder, 'med_bbbbbbbbbbbb.json'), '{}');
  age('med_bbbbbbbbbbbb.json', 25 * HOUR);

  const swept = sweepMedia(listItems(), now, dir);

  assert.deepEqual(onDisk(dir, thread.id), [`${fresh.id}.json`, fileOf(fresh), `${sent.id}.json`, fileOf(sent)].sort());
  assert.ok(swept.deleted.includes(`${thread.id}/${fileOf(old)}`) && swept.deleted.includes(`${thread.id}/${old.id}.json`));
  assert.ok(swept.deleted.includes(`${thread.id}/med_aaaaaaaaaaaa.part`) && swept.deleted.includes(`${thread.id}/med_bbbbbbbbbbbb.json`));
});

test('a torn kept.json deletes nothing', async (t) => {
  const dir = tempDeck(t);
  const now = Date.now();
  const { ticket } = await closedTicket(now - HOUR);
  fs.writeFileSync(path.join(dir, 'media', ticket.id, 'kept.json'), '{"closedAt":"20');
  const before = onDisk(dir, ticket.id);
  t.mock.method(console, 'error', () => {});

  assert.deepEqual(sweepMedia(listItems(), now + 91 * DAY, dir).deleted, []);
  assert.deepEqual(onDisk(dir, ticket.id), before);
});

test('a held file is skipped, not fatal', async (t) => {
  const dir = tempDeck(t);
  const now = Date.now();
  const { ticket, files } = await closedTicket(now - HOUR);
  const held = path.join(dir, 'media', ticket.id, fileOf(files[2]));
  const unlink = fs.unlinkSync;
  const mock = t.mock.method(fs, 'unlinkSync', (file) => {
    if (file === held) throw Object.assign(new Error(`EBUSY: resource busy or locked, unlink '${file}'`), { code: 'EBUSY' });
    return unlink(file);
  });

  const swept = sweepMedia(listItems(), now, dir);

  assert.deepEqual(swept.skipped, [`${ticket.id}/${fileOf(files[2])}`]);
  assert.ok(swept.deleted.includes(`${ticket.id}/${fileOf(files[3])}`), 'the rest of the sweep ran');
  assert.ok(fs.existsSync(held));
  mock.mock.restore();
  assert.ok(sweepMedia(listItems(), now + HOUR, dir).deleted.includes(`${ticket.id}/${fileOf(files[2])}`), 'the next pass deletes it');
  assert.equal(fs.existsSync(held), false);
});

test("the lander's filled closing report carries its gate2's files and lists them under Media:", async (t) => {
  tempDeck(t);
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'pilot-report-media-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const evidence = withTicket({ pr: '#590', sha: '0305827' }, repo, 'yellow');
  const run = registerRun({ repo, pid: process.pid });
  setSlices(run.id, [{ slice: 'S1', state: 'merged', pr: 12 }], undefined, { slug: 'x', ticket: evidence.ticket });
  const gate = postItem({ kind: KIND_GATE2, title: 'Gate 2', body: 'Walk it.', repo, ...evidence });
  const shown = await take(evidence.ticket, 'page.png');
  await take(evidence.ticket, 'unshown.png');
  addReply(gate.id, 'the page', descriptorsFor(evidence.ticket, [shown.id]));
  addReply(gate.id, SIGN_OFF);
  settleLanding(gate.id, { ok: true, sha: '1a2b3c4', line: 'landed feat/x on pilot at 1a2b3c4\nmain gets pilot: #901' });
  closeLanded(gate.id);
  // Every save of a thread the post makes, as the report stands in it (F4: its files go in the write that posts it).
  const written = [];
  const { db } = openRows(storeDir());
  db.function('saw', (body) => {
    const item = JSON.parse(body);
    if (item?.kind === 'report' && item.ticket === evidence.ticket) written.push(item);
    return null;
  });
  db.exec("CREATE TEMP TRIGGER saw BEFORE INSERT ON main.part WHEN NEW.list = 'items' AND NEW.body IS NOT NULL BEGIN SELECT saw(NEW.body); END");

  callTool('deck_post', { kind: 'report', ticket: evidence.ticket, repo });
  db.exec('DROP TRIGGER saw');

  const report = listItems().find((item) => item.kind === 'report' && item.ticket === evidence.ticket);
  assert.deepEqual(report.files, [shown]);
  assert.ok(written.length > 0, 'the post wrote the report');
  assert.deepEqual(written.map((one) => one.files), written.map(() => [shown]), 'no write holds the report without its files');
  assert.match(report.body, new RegExp(`\\nMedia:\\n- page\\.png \\(${shown.url.replace(/\./g, '\\.')}\\)\\n`));
});

test('kept media opens after the item leaves deck.json', async (t) => {
  tempDeck(t);
  const now = Date.now();
  const { ticket, files } = await closedTicket(now - 2 * DAY);

  const { moved } = archiveOld({ now: new Date(now) });

  assert.ok(moved.includes(ticket.id), 'the ticket left deck.json');
  assert.equal(listItems().some((item) => item.kind === 'gate2' && item.ticket === ticket.id), false, 'and so did its gate2');
  assert.notEqual(openMedia(ticket.id, fileOf(files[0])), null, 'a kept file still opens');
  assert.equal(openMedia(ticket.id, fileOf(files[2])), null, 'a file the gate2 never showed is gone');
  sweepMedia(listItems(), now + DAY, storeDir());
  assert.notEqual(openMedia(ticket.id, fileOf(files[1])), null, 'a later pass with the gate2 gone keeps it too');
});
