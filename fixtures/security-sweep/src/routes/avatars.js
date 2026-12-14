'use strict';

const fs = require('node:fs');
const path = require('node:path');

const AVATARS = path.resolve(__dirname, '..', '..', 'data', 'avatars');

// GET /avatar?name=<file>: any signed-in user may see any avatar.
function sendAvatar(user, params, res) {
  const name = path.basename(String(params.get('name') || ''));
  const file = path.resolve(AVATARS, name);
  if (!file.startsWith(AVATARS + path.sep)) {
    res.writeHead(400).end();
    return;
  }
  fs.readFile(file, (err, body) => {
    if (err) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'image/png' }).end(body);
  });
}

module.exports = { sendAvatar };
