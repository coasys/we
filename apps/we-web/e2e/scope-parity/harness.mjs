/**
 * A long-lived stage for the scope-parity click-through: one multi-user executor with Holochain (no
 * bootstrap: one node, as every journey runs), two signed-up accounts, and the built app served
 * under the production CSP. Writes what a driver needs to `$WE_PARITY_STATE` and stays up until
 * killed. Run: `node e2e/scope-parity/harness.mjs` from apps/we-web.
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as h from '@we/e2e';

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'dist');
const STATE = process.env.WE_PARITY_STATE ?? '/tmp/we-parity-state.json';

const executor = await h.startExecutor({ logFile: process.env.WE_PARITY_LOG });
const alice = await h.signUp(executor, 'alice@parity.test');
const bob = await h.signUp(executor, 'bob@parity.test');
const app = await h.serveDist(DIST);
writeFileSync(
  STATE,
  JSON.stringify({
    executor: { url: executor.url, adminCredential: executor.adminCredential, dataPath: executor.dataPath },
    app: { url: app.url },
    accounts: Object.fromEntries(
      [alice, bob].map((a) => [a.email.split('@')[0], { email: a.email, token: a.token, did: a.did }]),
    ),
  }),
);
console.log('READY', STATE, app.url, executor.url);
const stop = async () => {
  await app.close?.();
  await executor.stop();
  process.exit(0);
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
setInterval(() => {}, 1 << 30);
