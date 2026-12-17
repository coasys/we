/**
 * Two agents on a real executor with Holochain (`AD4M_REAL_STATE` = the state file
 * `apps/we-web/e2e/scope-parity/harness.mjs` writes: a multi-user executor, two accounts).
 * The app's own wiring (`scopeOptionsForAd4mClient`) per account: alice makes a local space and
 * publishes it (a p-diff-sync neighbourhood), bob joins by the URL, and then
 *
 * - a record alice writes reaches bob's reads (the neighbourhood syncs through Holochain);
 * - a SIGNAL alice sends reaches bob's `onMessage`, `from` = alice; one sent `TO` bob as well;
 * - members and profiles read across the two.
 *
 * Skipped without `AD4M_REAL_STATE`.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

import type { DatasetHandle } from '@we/backend-shared';
import { getEntityForDataset } from '@we/entities';
import { describe, expect, it } from 'vitest';

import { createScopeBackendPorts, scopeOptionsForAd4mClient } from '../src/index';

const STATE = process.env.AD4M_REAL_STATE;
const CLIENT =
  process.env.AD4M_CLIENT ?? '/home/data/code/we-ad4m-spec/packages/e2e/node_modules/@coasys/ad4m/lib/index.js';

async function until<T>(read: () => Promise<T>, ok: (v: T) => boolean, ms: number, what: string): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await read();
    if (ok(v)) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}: ${JSON.stringify(v)}`);
    await new Promise((r) => setTimeout(r, 1000));
  }
}

describe.skipIf(!STATE)('two agents on a real executor (Holochain)', () => {
  it('sync, SIGNAL broadcast and TO, members and profiles', async () => {
    const state = JSON.parse(readFileSync(STATE!, 'utf8')) as {
      executor: { url: string };
      accounts: Record<string, { token: string; did: string }>;
    };
    const { Ad4mClient } = (await import(pathToFileURL(CLIENT).href)) as {
      Ad4mClient: new (u: string, t: string) => unknown;
    };
    const make = (who: 'alice' | 'bob') => {
      const client = new Ad4mClient(state.executor.url, state.accounts[who].token);
      const ports = createScopeBackendPorts(
        { selfId: () => state.accounts[who].did },
        scopeOptionsForAd4mClient(client, { prefer: 'peer-to-peer' }),
      );
      return { ports, did: state.accounts[who].did };
    };
    const alice = make('alice');
    const bob = make('bob');

    const local = await alice.ports.lifecycle.create(`signal-test-${Date.now()}`);
    const { CORE_MANIFEST } = await import('@we/entities/manifest');
    await alice.ports.schemas.installModules(
      local.handle,
      Object.values(alice.ports.schemas.declareInDataset(local.handle, CORE_MANIFEST, { moduleId: 'core' })),
    );
    const { uri } = await alice.ports.lifecycle.publish!(local.id);
    expect(uri).toMatch(/^neighbourhood:\/\//);
    const joined = await bob.ports.lifecycle.join!(uri);

    // Sync: alice's record reaches bob.
    const Topic = getEntityForDataset('Topic', local.handle) as unknown as {
      create(d: unknown, v: Record<string, unknown>): Promise<{ id: string }>;
      findAll(d: unknown, q?: Record<string, unknown>): Promise<{ id: string; name?: string }[]>;
    };
    await Topic.create(local.handle, { name: 'synced through Holochain' });
    const seen = await until(
      () => Topic.findAll(joined.handle, { where: { name: 'synced through Holochain' } }).catch(() => []),
      (rows) => rows.length > 0,
      180_000,
      "alice's topic on bob's side",
    );
    expect(seen[0]?.name).toBe('synced through Holochain');

    // SIGNAL: broadcast, then TO bob.
    const got: [string, unknown][] = [];
    const bobChannel = bob.ports.ephemeral(joined.handle as DatasetHandle)!.channel('typing');
    bobChannel.onMessage((from, payload) => got.push([from, payload]));
    const aliceChannel = alice.ports.ephemeral(local.handle as DatasetHandle)!.channel('typing');
    const results: { ok: boolean; error?: string }[] = [];
    aliceChannel.onPublishResult?.((r) => results.push(r));
    await until(
      async () => {
        aliceChannel.publish({ typing: true });
        await new Promise((r) => setTimeout(r, 2000));
        return got.length;
      },
      (n) => n > 0,
      120_000,
      'a broadcast to arrive',
    );
    expect(got[0]).toEqual([alice.did, { typing: true }]);
    // Sends before the link language was installed are refused (as on the AD4M backend); from
    // the first delivery on, every send is acked.
    const settled = results.length;
    aliceChannel.publish({ dm: 1 }, { agentId: bob.did });
    await until(async () => got.some(([, p]) => (p as { dm?: number }).dm === 1), Boolean, 60_000, 'a TO signal');
    // Each send the scope took is acked; a failure would name the executor's refusal.
    expect(results.slice(settled).filter((r) => !r.ok)).toEqual([]);

    // Members and profiles across the two.
    const members = await until(
      () => alice.ports.lifecycle.members!(local.id),
      (m) => m.includes(bob.did),
      120_000,
      'bob as a member',
    );
    expect(members).toContain(bob.did);
    await alice.ports.profiles.publish({ firstName: 'Alice-real' });
    const profile = await until(
      () => bob.ports.profiles.get(alice.did),
      (p) => p.firstName === 'Alice-real',
      120_000,
      "alice's profile",
    );
    expect(profile.firstName).toBe('Alice-real');
  }, 600_000);
});
