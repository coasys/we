/**
 * People on a local node, each in a browser window of their own, for trying by hand what more than one
 * person does: messaging, calls, a shared space. Not a test: it opens the windows and waits.
 *
 *   node apps/we-web/e2e/people.mjs [Name ...]     (default: Alma Ben Cleo)
 *
 * Starts an executor (`AD4M_EXECUTOR`, `AD4M_SEED`, `AD4M_LANGUAGE_SETTINGS`, as the journeys do),
 * signs each name up on it, and opens the app for each on WE's own app with their name set and direct
 * messages switched on. Serves the last `pnpm build:web`; with `WE_APP_URL` set it opens that instead,
 * such as `pnpm dev:web`'s address, so changes show as they are made. A seed whose languages are kept
 * in local files is read only under the executor's working directory: start from that directory.
 *
 * Ctrl-C closes the windows and stops the executor.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as h from '@we/e2e';

import { openPerson } from './steps/people.mjs';

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const names = process.argv.slice(2).length ? process.argv.slice(2) : ['Alma', 'Ben', 'Cleo'];

const opened = [];
const executor = await h.startExecutor();
const app = process.env.WE_APP_URL ? { url: process.env.WE_APP_URL, close: async () => {} } : await h.serveDist(DIST);
const browser = await h.launchBrowser({ headless: false });

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  console.log('\nClosing the windows and stopping the executor…');
  for (const device of opened) await device.close().catch(() => {});
  await browser.close().catch(() => {});
  await app.close();
  await executor.stop();
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

console.log(`Executor at ${executor.url}`);
for (const name of names) {
  const { account } = await openPerson({
    browser,
    executor,
    appUrl: app.url,
    name,
    opened,
    viewport: { width: 1100, height: 800 },
  });
  console.log(`${name}: ${account.did}`);
}
console.log(`\n${names.join(', ')} are signed in, each in a window of their own. Ctrl-C to finish.`);
