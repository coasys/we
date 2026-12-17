/**
 * Experiment (REAL-MOSS-DEMO.md): a throwaway REAL AD4M executor for the semtree demo.
 * Fresh data dir in the temp dir, free ports, no bootstrap/proxy/mDNS, one agent (desktop mode).
 * Prints the we-preview URL to open, writes it to $OUT (default /tmp/ad4m-demo.json), stays up.
 *
 *   AD4M_EXECUTOR=/path/to/ad4m-executor node scripts/ad4m-demo-executor.mjs
 */
import { writeFileSync } from 'node:fs';

import { startExecutor } from '../../../packages/e2e/src/executor.mjs';

const ex = await startExecutor({ multiUser: false });
const me = await ex.admin.agent.me();
const info = {
  url: ex.url,
  token: ex.adminCredential,
  did: me.did,
  preview: `http://localhost:${process.env.PREVIEW_PORT ?? 3100}/?backend=scope&scope=ad4m&url=${encodeURIComponent(ex.url)}&token=${encodeURIComponent(ex.adminCredential)}`,
};
writeFileSync(process.env.OUT ?? '/tmp/ad4m-demo.json', JSON.stringify(info, null, 2));
console.log(JSON.stringify(info, null, 2));
const stop = async () => {
  await ex.stop();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
setInterval(() => {}, 1 << 30);
