/**
 * `/api/steps`, the list of standard steps (standard-steps spec 1, 7) for `pilot steps`: GET answers the list, with
 * `recent=<repo path>` that repository's recent steps too, and POST changes one step, `from=`
 * the folder it was sent in. A write from a page is refused as `/api/budget`'s is: a page sends an Origin and the CLI does not. Its own module so the route table stays small.
 */

import { announceChange, readJsonBody, sendJson } from './server-wait.mjs';
import { listedSteps, recentSteps, setStep } from './standard-steps.mjs';

export async function stepsRoute(request, response, query) {
  if (request.method === 'GET') {
    const repo = query.get('recent');
    return sendJson(response, 200, { steps: listedSteps(), ...(repo ? { recent: recentSteps(repo) } : {}) });
  }
  if (request.headers.origin !== undefined) return sendJson(response, 403, { error: 'a standard step is changed from the terminal, with pilot steps set' });
  const steps = setStep(await readJsonBody(request), query.get('from') ?? undefined);
  announceChange('steps');
  return sendJson(response, 200, { steps });
}
