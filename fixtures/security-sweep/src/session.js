'use strict';

const crypto = require('node:crypto');

// Sessions live in memory: a token maps to the user it was issued to.
const sessions = new Map();

function issue(user) {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, user);
  return token;
}

function userFor(cookieHeader) {
  const match = /(?:^|;\s*)sid=([0-9a-f]{64})(?:;|$)/.exec(cookieHeader);
  return match ? sessions.get(match[1]) || null : null;
}

module.exports = { issue, userFor };
