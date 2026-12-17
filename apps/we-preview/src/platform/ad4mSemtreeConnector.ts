/**
 * `?backend=scope&scope=ad4m&url=<executor>&token=<credential>` (experiment, REAL-MOSS-DEMO.md): the SAME
 * semtree VIEW `Polls` and the SAME compiled template as the Moss run, with `Poll` held by a REAL AD4M
 * executor. adapter-ad4m comes from the local ad4m-spec checkout (branch data/semtree-view-ad4m:
 * OPERATION as a one-step SDNA flow, ASK(CAN), INVOKE), aliased as `@ad4m-spec-local/ad4m`.
 *
 * In AD4M the "poll tool" is the perspective's social DNA: this connector installs the Poll shape and
 * the close/reopen OPERATIONs into the perspective once (SHACL + flows), and three polls if it has none.
 * WE's own bookkeeping goes to a memory scope, as in the Moss run (splitScope).
 */
import { type Scope, t, type Tree } from '@ad4m-spec/core';
import { createMemoryHome, createNeighbourhoodRegistry } from '@ad4m-spec/memory-scope';
import { lendScopeCan } from '@shared/scopeCan';
import type { BackendConnector, BackendInitResult } from '@we/app-shell/shared';
import { createScopeBackendPorts, POLL_MANIFEST, POLL_SHAPE } from '@we/backend-scope';
import { getEntityForDataset } from '@we/entities';
import { CORE_MANIFEST } from '@we/entities/manifest';
import { applyFixture } from '@we/template-fixtures';
import { createSignal } from 'solid-js';

import { splitScope, TEMPLATE_ID, VIEW } from './mossConnector';

const PERSPECTIVE_NAME = 'Semtree demo (AD4M)';
const PREFIX = 'ad4m-';

export function useAd4mSemtree(): boolean {
  const p = new URLSearchParams(window.location.search);
  return p.get('backend') === 'scope' && p.get('scope') === 'ad4m';
}

/** adapter-ad4m and memory-scope both mint `live-N`: rename the remote's handles so the split can route. */
function prefixHandles(s: Scope): Scope {
  const out = (tr: Tree): Tree => ({
    ...tr,
    ...(tr.symbol === 'HANDLE' && typeof tr.value === 'string' ? { value: PREFIX + tr.value } : {}),
    ...(tr.children ? { children: tr.children.map(out) } : {}),
  });
  const inn = (tr: Tree): Tree => ({
    ...tr,
    ...(tr.symbol === 'HANDLE' && typeof tr.value === 'string' && tr.value.startsWith(PREFIX)
      ? { value: tr.value.slice(PREFIX.length) }
      : {}),
    ...(tr.children ? { children: tr.children.map(inn) } : {}),
  });
  return {
    send: async (sig) => out(await s.send(inn(sig))),
    on: (h, l) => s.on(h.startsWith(PREFIX) ? h.slice(PREFIX.length) : h, (a) => l(out(a))),
  };
}

const operation = (name: string, from: string, to: string, by: string) =>
  t(
    'OPERATION',
    undefined,
    t('NAME', name),
    t('ON', 'Poll'),
    t('REQUIRES', `/POLL(STATUS="${from}")`),
    t('BY', by),
    t('ACTION', undefined, t('UPDATE', undefined, t('SET', undefined, t('STATUS', to)))),
  );

export const ad4mSemtreeConnector: BackendConnector = {
  async initialize(ctx): Promise<BackendInitResult> {
    const q = new URLSearchParams(window.location.search);
    const url = q.get('url') ?? 'http://127.0.0.1:12100';
    const token = q.get('token') ?? '';
    const { Ad4mClient } = await import('@coasys/ad4m');
    const ad4m = await import('@ad4m-spec-local/ad4m');
    const client = new Ad4mClient(url, token);
    const agent = (await client.agent.me()).did as string;

    const all = await client.perspective.all();
    let p = all.find((x: { name?: string }) => x.name === PERSPECTIVE_NAME);
    const fresh = !p;
    p ??= await client.perspective.add(PERSPECTIVE_NAME);
    const raw = ad4m.createAd4mScope({ perspective: p, agent, address: `ad4m://perspective/${p.uuid}` });
    const emit = (...c: Tree[]) => raw.send(t('EMIT', undefined, ...c));
    if (fresh) {
      for (const op of [
        t('CREATE', undefined, POLL_SHAPE),
        t('CREATE', undefined, operation('close', 'open', 'closed', 'author')),
        t('CREATE', undefined, operation('reopen', 'closed', 'open', 'anyone')),
      ])
        console.log('[ad4m demo] install', JSON.stringify(await emit(op)));
      for (const [qq, s, n] of [
        ['Ship the AD4M adapter?', 'open', 9],
        ['Same view on Moss and AD4M?', 'open', 5],
        ['Keep SPARQL as the only query language?', 'closed', 2],
      ] as const)
        await emit(t('CREATE', undefined, t('SHAPE', 'Poll'), t('QUESTION', qq), t('STATUS', s), t('VOTES', n)));
    }
    const remote = prefixHandles(raw);
    (window as unknown as Record<string, unknown>).__ad4m = { client, perspective: p, scope: raw };

    const home = createMemoryHome({ agent, neighbourhoods: createNeighbourhoodRegistry() });
    const spaces = new Map<string, Scope>();
    const ports = createScopeBackendPorts(ctx, {
      home: home.scope,
      scopeFor: (address) => {
        const local = home.neighbourhood(address);
        if (!local) return undefined;
        if (!spaces.has(address))
          spaces.set(
            address,
            splitScope(local, remote, new Set(['POLL']), {
              // adapter-ad4m mints `ad4m://obj/…`; WE's own records are `mem://…` or `urn:uuid:…`.
              isRemoteId: (id) => id.startsWith('ad4m://'),
              isRemoteHandle: (h) => h.startsWith(PREFIX),
            }),
          );
        return spaces.get(address);
      },
    });
    const [version, setVersion] = createSignal(0);
    ports.can.onChange(() => setVersion((v) => v + 1));
    lendScopeCan(ports.can, version);

    await ports.profiles.publish({ firstName: 'Preview', lastName: 'User', handle: 'preview' });
    const ref = await ports.lifecycle.create('AD4M perspective');
    const core = ports.schemas.declareInDataset(ref.handle, CORE_MANIFEST, { moduleId: 'core' });
    await ports.schemas.installModules(ref.handle, Object.values(core));
    // The shape is already in the perspective; WE declares its own view of it (entity manifest).
    const compiled = ports.schemas.declareInDataset(ref.handle, POLL_MANIFEST as never, { moduleId: 'ad4m' });
    await ports.schemas
      .installModules(ref.handle, Object.values(compiled))
      .catch((e: unknown) => console.warn('[ad4m demo] Poll install (already there is fine):', e));
    await applyFixture(
      {
        getEntity: (name: string, dataset: unknown) => getEntityForDataset(name, dataset) as never,
        dataset: ref.handle,
        datasetId: ref.id,
        declareShape: (manifest: unknown, moduleId: string) =>
          ports.schemas.declareInDataset(ref.handle, manifest as never, { moduleId }),
      },
      {
        id: 'ad4m-polls',
        templateId: TEMPLATE_ID,
        space: { name: 'AD4M perspective', description: 'Polls in a real AD4M perspective, same semtree VIEW' },
        agents: [],
        content: [],
      },
    );
    (window as unknown as Record<string, unknown>).__wePreview = {
      fixture: 'ad4m-polls',
      templateId: TEMPLATE_ID,
      datasetId: ref.id,
      path: `/space/${ref.id}`,
      template: VIEW.template,
    };
    return { client: {}, ports };
  },
};
