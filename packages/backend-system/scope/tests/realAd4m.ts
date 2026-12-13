/* eslint-disable @typescript-eslint/no-explicit-any -- the AD4M client is imported dynamically, untyped (no @coasys/ad4m dependency) */
/**
 * The real-executor lane's connection: an `Ad4mClient` against an AD4M executor the caller
 * already started (`AD4M_REAL=1`, `AD4M_URL`, `AD4M_TOKEN`). Nothing here starts or stops an
 * executor — see ad4m's tests/js `startExecutor` for the recipe (temp data dir, admin
 * credential, `--run-holochain false` is enough for local perspectives).
 *
 * The client is loaded from `AD4M_CLIENT` (default: a sibling ad4m checkout's `core/lib`), so
 * the backend package keeps no `@coasys/ad4m` dependency.
 */
import { pathToFileURL } from 'node:url';

export const REAL = process.env.AD4M_REAL === '1';

let clientP: Promise<{ client: any; did: string }> | undefined;

export function realClient(): Promise<{ client: any; did: string }> {
  clientP ??= (async () => {
    const lib = process.env.AD4M_CLIENT ?? '/home/data/code/ad4m/core/lib/index.js';
    const { Ad4mClient } = await import(pathToFileURL(lib).href);
    const client = new Ad4mClient(process.env.AD4M_URL ?? 'http://127.0.0.1:27311', process.env.AD4M_TOKEN ?? '');
    const status = await client.agent.status();
    if (!status.isInitialized) await client.agent.generate('passphrase');
    else if (!status.isUnlocked) await client.agent.unlock('passphrase');
    const me = await client.agent.me();
    return { client, did: me.did as string };
  })();
  return clientP;
}

/**
 * SIGNAL lives on the perspective's NeighbourhoodProxy, not on the PerspectiveProxy: the
 * adapter's `neighbourhood` option gets these four methods, resolved per call.
 */
export function signalsOf(proxy: any): any {
  const nh = () => proxy.getNeighbourhoodProxy();
  return {
    sendSignalU: (...a: any[]) => nh().sendSignalU(...a),
    sendBroadcastU: (...a: any[]) => nh().sendBroadcastU(...a),
    addSignalHandler: (...a: any[]) => nh().addSignalHandler(...a),
    removeSignalHandler: (...a: any[]) => nh().removeSignalHandler(...a),
  };
}
