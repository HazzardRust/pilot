/** compaction-trial spec 7: the one line the lane adds to a hand-off while the trial's comparison is owed. */

'use strict';

const path = require('path');
const { pathToFileURL } = require('url');

const { log, traceFile } = require('./wrapper-log.js');

const COMPACTIONS_URL = pathToFileURL(path.join(__dirname, '..', '..', 'deck', 'compactions.mjs')).href;

/** The line, or null when nothing is owed. A check that fails costs the hand-off nothing: it is a log line. */
async function comparisonLine() {
  try {
    const { comparisonDue, DUE_AT } = await import(COMPACTIONS_URL);
    if (!comparisonDue({ traceDir: path.dirname(traceFile()) })) return null;
    return 'COMPARISON DUE: the pilot has compacted ' + DUE_AT + ' times or more; run `pilot compactions` and do what it prints.';
  } catch (err) {
    log('lane: comparison not checked (' + (err && err.message ? err.message : String(err)) + ')');
    return null;
  }
}

module.exports = { comparisonLine: comparisonLine };
