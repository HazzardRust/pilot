'use strict';

const fs = require('node:fs');
const path = require('node:path');

const REPORTS = path.resolve(__dirname, '..', '..', 'data', 'reports');

// GET /report?file=<file>: a user reads the reports in their own folder.
function sendReport(user, params, res) {
  const file = path.join(REPORTS, user.id, String(params.get('file') || ''));
  fs.readFile(file, 'utf8', (err, body) => {
    if (err) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'text/plain' }).end(body);
  });
}

module.exports = { sendReport };
