import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * The endpoints this build serves, from `config/<COASYS_ENV>.json`, as the JSON text a vite `define`
 * inlines. `staging` when it is unset: a developer's build and a pull request preview must never
 * point at production's identity site. Anything but the four names stops the build rather than
 * falling back to one of them. Both web entries (`apps/we-web`, `apps/coasys`) read it here.
 *
 * `e2e` is the live suite's (`apps/we-web/e2e-live`): it starts the identity site and the other
 * services on ports it picks at run time, so it has no file. It names the two origins in
 * `COASYS_E2E_ENDPOINTS` (JSON, the fields of the files), and a build without them stops.
 */
export function endpointsDefine() {
  const env = process.env.COASYS_ENV ?? 'staging';
  if (env === 'e2e') {
    const given = process.env.COASYS_E2E_ENDPOINTS;
    if (!given) throw new Error('COASYS_ENV=e2e needs COASYS_E2E_ENDPOINTS: the two origins as JSON');
    return JSON.stringify(JSON.parse(given));
  }
  if (env !== 'production' && env !== 'staging' && env !== 'development') {
    throw new Error(`COASYS_ENV must be "production", "staging", "development" or "e2e", got "${env}"`);
  }
  return readFileSync(path.resolve(import.meta.dirname, `${env}.json`), 'utf8');
}
