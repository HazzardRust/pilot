// K1 experiment: does an open plain (recommended, non-blocking) question hold a signoff/gate1 post?
// Run with PILOT_DECK_DIR=<temp dir>; argv[2] = worktree root, argv[3] = repo, argv[4] = `blocking` to post the
// question `blocking: true` on a ticket (S1 of gate1-over-plain-questions: that one still refuses the post).
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const root = process.argv[2];
const items = await import(pathToFileURL(path.join(root, 'deck', 'store-items.mjs')).href);
const repo = process.argv[3];
const blocking = process.argv[4] === 'blocking';
const AUTH = 'pilot:pilot';
const tryPost = (label, args) => {
  try { const it = items.postItem(args); console.log(label, 'POSTED', it.id ?? JSON.stringify(it).slice(0, 80)); return it; }
  catch (e) { console.log(label, 'REFUSED', String(e.message).slice(0, 220)); return null; }
};
// A blocking question needs a ticket to name (ticket-states S18).
const ticket = blocking
  ? tryPost('ticket', { kind: 'ticket', title: 'K1', body: '> fix the thing\n\n1. It is done. *The test shows it.*\n\nThread itm_d2f9ed260436.', repo, sliceCount: 1, author: AUTH })
  : null;
const extra = ticket ? { blocking: true, ticket: ticket.id } : {};
const bar = ticket ? '\n\nBar: schema — the experiment needs one that refuses' : '';
const q = () => tryPost('question', { kind: 'question', title: 'Plain question with a default', body: `Default: A. Cost: none.\n\nResearch: none, preference.${bar}`, options: ['A', 'B'], recommended: 'A', repo, author: AUTH, ...extra });
const s = (label) => tryPost(label, { kind: 'signoff', title: 'Sign off the plan', body: 'Plan ready.', repo, author: AUTH });
// A blocking question is answered by the user first, as the deck requires before any close (S18).
const tryResolve = (it, why) => {
  try { if (blocking && it.kind === 'question') items.addReply(it.id, 'A'); items.resolveItem(it.id, why, AUTH); console.log('resolved', it.id); }
  catch (e) { console.log('resolve', it.id, 'REFUSED', String(e.message).slice(0, 220)); }
};
const q1 = q();
s('signoff with question OPEN');
if (q1) tryResolve(q1, 'Default A taken');
const s2 = s('signoff with question CLOSED');
if (s2) tryResolve(s2, 'experiment done');
const q2 = q();
s('signoff with a question OPEN again (revert)');
if (q2) tryResolve(q2, 'experiment done');
