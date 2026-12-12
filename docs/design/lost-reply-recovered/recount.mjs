// Spec 6's recount, read-only over a deck store: each user reply delivered to a crew kind,
// answered as of its time-up (deliveredAt + 5 min) under the old rule (any later `from: pilot`
// message) and the new one (a message by the owner kind, stamped after deliveredAt).
// Usage: node docs/design/lost-reply-recovered/recount.mjs <deck.json>
import fs from 'node:fs';
import { messagesOf } from '../../../deck/items.mjs';

const deck = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const ANSWER_MS = 5 * 60 * 1000;
let delivered = 0;
let answeredOld = 0;
let answeredNew = 0;
const flips = [];
for (const item of deck.items) {
  const messages = messagesOf(item);
  messages.forEach((reply, index) => {
    const owner = reply.deliveredTo;
    if (reply.from !== 'user' || !reply.deliveredAt || typeof owner !== 'string' || owner === 'pilot') return;
    delivered += 1;
    const handed = Date.parse(reply.deliveredAt);
    const later = messages.slice(index + 1).filter((m) => Date.parse(m.repliedAt) <= handed + ANSWER_MS);
    const old = later.some((m) => m.from === 'pilot');
    const now = later.some((m) => m.from === 'pilot' && m.author === owner && Date.parse(m.repliedAt) > handed);
    if (old) answeredOld += 1;
    if (now) answeredNew += 1;
    if (old && !now) flips.push(`${item.id} owner=${owner} seq=${reply.seq}`);
  });
}
console.log(JSON.stringify({ delivered, answeredOld, answeredNew, flips }, null, 1));
