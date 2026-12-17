/**
 * `?backend=scope&scope=moss` (experiment, SEMTREE-VIEW.md): WE over its scope backend, with one space
 * whose records of the Moss tool's shapes come from a Moss group.
 *
 * The Moss side is ad4m-spec's `scope-moss-semtree` in-process host (local branch, aliased in
 * vite.config.ts as `@ad4m-spec-local/moss`): a poll tool owns `Poll`, declares `close`/`reopen`, and
 * makes three polls. WE's own Moss scope sits on the same group topic.
 *
 * The space's scope is split by shape: the tool's shapes (and CAN/INVOKE, and live handles it minted)
 * go to WE's Moss scope; WE's own bookkeeping in the space (Space, templates, settings — CORE_MANIFEST)
 * goes to a memory scope, because a Moss group has no place for it. Nothing is faked: every Poll a
 * template reads is an ASK answered by the Moss scope, every press an INVOKE the poll tool applies.
 *
 * The space opens on the template compiled from the semtree VIEW `Polls`.
 */
import type { Scope, Tree } from '@ad4m-spec/core';
import { createMemoryHome, createNeighbourhoodRegistry } from '@ad4m-spec/memory-scope';
// From source, not `@we/app-shell/shared` (that export is the built dist, a second module instance
// whose lent CAN the renderer's `can()`, compiled from source through `@shared`, never sees).
import { lendScopeCan } from '@shared/scopeCan';
import type { BackendConnector, BackendInitResult } from '@we/app-shell/shared';
import { templateRegistry } from '@we/app-shell/solid';
import {
  compileSemtreeView,
  createScopeBackendPorts,
  POLL_MANIFEST,
  POLLS_VIEW,
  startMossPollGroup,
} from '@we/backend-scope';
import { getEntityForDataset } from '@we/entities';
import { CORE_MANIFEST } from '@we/entities/manifest';
import { applyFixture, type Fixture } from '@we/template-fixtures';
import { createSignal } from 'solid-js';

import { connectWeave, WEAVE_ROLE } from './weaveBridge';

export const MOSS_AGENT = 'did:preview:me';

export function useMossScope(): boolean {
  if (WEAVE_ROLE === 'we') return true;
  const p = new URLSearchParams(window.location.search);
  return p.get('backend') === 'scope' && p.get('scope') === 'moss';
}

/** One scope over two: the Moss tool's shapes to `moss`, the rest to `local`. */
export interface SplitRoute {
  /** an instance id that lives in the remote scope */
  isRemoteId: (id: string) => boolean;
  /** a live handle the remote scope minted */
  isRemoteHandle: (h: string) => boolean;
}
const MOSS_ROUTE: SplitRoute = {
  isRemoteId: (id) => id.startsWith('moss:'),
  isRemoteHandle: (h) => h.startsWith('moss-live-'),
};

export function splitScope(local: Scope, moss: Scope, mossShapes: Set<string>, r: SplitRoute = MOSS_ROUTE): Scope {
  const isMossPattern = (p: unknown) =>
    typeof p === 'string' && mossShapes.has(/^\/([A-Z_][A-Z0-9_]*)/.exec(p)?.[1] ?? '');
  const child = (tree: Tree, sym: string) => tree.children?.find((c) => c.symbol === sym);
  const mossOp = (op: Tree): boolean => {
    if (op.symbol === 'INVOKE') return true;
    if (op.symbol === 'BATCH') return (op.children ?? []).some(mossOp);
    const shape = child(op, 'SHAPE');
    if (op.symbol === 'CREATE' && shape) {
      const name = shape.children ? child(shape, 'NAME')?.value : shape.value;
      return typeof name === 'string' && mossShapes.has(name.toUpperCase());
    }
    const inst = child(op, 'INSTANCE')?.value;
    return typeof inst === 'string' && r.isRemoteId(inst);
  };
  const route = (sig: Tree): Scope => {
    if (sig.symbol === 'ASK') {
      if (child(sig, 'CAN')) {
        const id = child(child(sig, 'CAN')!, 'INSTANCE')?.value;
        return typeof id === 'string' && r.isRemoteId(id) ? moss : local;
      }
      return isMossPattern(child(sig, 'PATTERN')?.value) ? moss : local;
    }
    if (sig.symbol === 'EMIT') return (sig.children ?? []).some(mossOp) ? moss : local;
    if (sig.symbol === 'CANCEL') return r.isRemoteHandle(String(child(sig, 'HANDLE')?.value)) ? moss : local;
    return local;
  };
  return {
    async send(sig) {
      if (sig.symbol === 'DESCRIBE') {
        const [a, b] = await Promise.all([local.send(sig), moss.send(sig)]);
        const dna = (x: Tree) => x.children?.find((c) => c.symbol === 'SOCIAL_DNA');
        const extra = (dna(b)?.children ?? []).filter((c) => c.symbol === 'SHAPE' || c.symbol === 'OPERATION');
        return {
          ...a,
          children: (a.children ?? []).map((c) =>
            c.symbol === 'SOCIAL_DNA' ? { ...c, children: [...(c.children ?? []), ...extra] } : c,
          ),
        };
      }
      return route(sig).send(sig);
    },
    on: (handle, l) => (r.isRemoteHandle(handle) ? moss : local).on(handle, l),
  };
}

const FIXTURE: Fixture = {
  id: 'moss-polls',
  templateId: '',
  space: { name: 'Moss group', description: 'A Moss group with a poll tool, drawn by a semtree VIEW' },
  agents: [],
  content: [],
};

// The view, compiled to WE's template format and registered as a bundled template is — at import,
// before the shell reads the registry.
export const VIEW = compileSemtreeView(POLLS_VIEW);
export const TEMPLATE_ID = String(VIEW.template.id);
const useAd4mView = () => {
  const p = new URLSearchParams(window.location.search);
  return p.get('backend') === 'scope' && p.get('scope') === 'ad4m';
};
if (useMossScope() || useAd4mView()) (templateRegistry as Record<string, unknown>)[TEMPLATE_ID] = VIEW.template;

export const mossConnector: BackendConnector = {
  async initialize(ctx): Promise<BackendInitResult> {
    const moss = await import('@ad4m-spec-local/moss');
    let agent = MOSS_AGENT;
    let group: { we: unknown };
    if (WEAVE_ROLE === 'we') {
      // Inside real Moss (REAL-MOSS-DEMO.md): WE's Moss scope sits on Moss's own semtree bus. The polls,
      // the operations and the INVOKE receipts come from the poll tool, a separate Moss tool.
      const weave = await connectWeave();
      agent = weave.agent;
      group = {
        we: moss.createMossSemtreeScope({ services: weave.semTrees, appletId: weave.appletId, agent, topic: 'group' }),
      };
    } else {
      group = await startMossPollGroup(moss as never, MOSS_AGENT);
    }
    (window as unknown as Record<string, unknown>).__moss = group;

    const view = VIEW;
    const templateId = TEMPLATE_ID;

    const home = createMemoryHome({ agent, neighbourhoods: createNeighbourhoodRegistry() });
    const spaces = new Map<string, Scope>();
    const ports = createScopeBackendPorts(ctx, {
      home: home.scope,
      scopeFor: (address) => {
        const local = home.neighbourhood(address);
        if (!local) return undefined;
        if (!spaces.has(address)) spaces.set(address, splitScope(local, group.we as never, new Set(['POLL'])));
        return spaces.get(address);
      },
    });

    // The CAN answers, lent to can() with a signal so a template is drawn again when one arrives.
    const [version, setVersion] = createSignal(0);
    ports.can.onChange(() => setVersion((v) => v + 1));
    lendScopeCan(ports.can, version);

    // A name, so the first-run "what should we call you?" prompt does not sit over the picture.
    await ports.profiles.publish({ firstName: 'Preview', lastName: 'User', handle: 'preview' });
    const ref = await ports.lifecycle.create(FIXTURE.space.name);
    // WE's own shapes go to the space's memory half, the tool's Poll to the Moss half (splitScope).
    const core = ports.schemas.declareInDataset(ref.handle, CORE_MANIFEST, { moduleId: 'core' });
    await ports.schemas.installModules(ref.handle, Object.values(core));
    const compiled = ports.schemas.declareInDataset(ref.handle, POLL_MANIFEST as never, { moduleId: 'moss' });
    await ports.schemas.installModules(ref.handle, Object.values(compiled));

    await applyFixture(
      {
        getEntity: (name: string, dataset: unknown) => getEntityForDataset(name, dataset) as never,
        dataset: ref.handle,
        datasetId: ref.id,
        declareShape: (manifest: unknown, moduleId: string) =>
          ports.schemas.declareInDataset(ref.handle, manifest as never, { moduleId }),
      },
      { ...FIXTURE, templateId },
    );

    (window as unknown as Record<string, unknown>).__wePreview = {
      fixture: FIXTURE.id,
      templateId,
      datasetId: ref.id,
      path: `/space/${ref.id}`,
      template: view.template,
    };
    return { client: {}, ports: ports };
  },
};
