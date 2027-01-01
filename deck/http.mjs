/**
 * `node:http` for what the daemon loads, without Node's fetch client. An `import` of `node:http` reads every export it
 * has, `WebSocket` among them, and that one loads the whole client: about 7 MB an idle deck never gives back. So does
 * the first `fetch`, so nothing the daemon runs at its start may call one.
 */
export const http = process.getBuiltinModule('node:http');

/** What `GET url` answers, as `{ status, body }`, the whole of it within `timeoutMs`; rejects with the connection's own error. */
export function getText(url, timeoutMs) {
  return new Promise((resolve, reject) => {
    const request = http.get(url, { agent: false, signal: AbortSignal.timeout(timeoutMs) }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { body += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, body }));
      response.on('error', reject);
    });
    request.on('error', reject);
    // An answer that is none, such as `101 Switching Protocols`, ends the request with neither of the above.
    request.on('close', () => reject(new Error('the connection closed without an answer')));
  });
}
