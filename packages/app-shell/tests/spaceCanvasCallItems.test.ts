/**
 * What a call's interpretation makes does not reach the space's canvas by itself.
 *
 * A pass files what it makes under the space's collection (`filedUnder` in the interpretation runtime) and
 * links it to the call it came from (`extractedFrom`). The space's canvas reads its members from that
 * collection, so every find of every call was a card on it, in the box of cards nobody had placed. The
 * interpretation lives on the call's own canvas; the space's holds what a person placed or linked
 * ("Link to space canvas", "Link all"). Read here through the real read path — the in-memory backend, the
 * graph's data host, the `canvas` seed — with the space template's own `hideWhere`, and the placements
 * written by the record store's own link.
 */
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import { manifestEntries, type ReadSources } from '@we/backend-shared';
import { getEntity } from '@we/entities';
import { CORE_MANIFEST } from '@we/entities/manifest';
import { canvasSeed } from '@we/graph-expanders';
import type { ExpanderContext } from '@we/graph-protocol';
import { evaluateExpression, listFunctions, parseExpression } from '@we/schema-shared';
import { coasys } from '@we/template-cartridges';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createGraphDataHost } from '../src/shared/graphDataHost';
import { toEntityShape } from '../src/shared/graphEntityShape';
import { createRecordCanvas } from '../src/shared/stores/records/canvas';
import { createRecordConnections } from '../src/shared/stores/records/connections';
import { operationRunner } from '../src/shared/stores/records/context';
import { createRecordKinds } from '../src/shared/stores/records/kinds';
import { reactivityPorts } from './support/engines';
import { runTestOperationsAs, testOperations, testPredictions } from './support/operations';

const ROOT = 'space-root';
const CALL = 'call-1';
const CANVAS = 'space-canvas';
const FILED = { id: ROOT, relation: 'children', entity: 'CollectionBlock' };

type Model = {
  create(p: unknown, data: Record<string, unknown>, options?: Record<string, unknown>): Promise<{ id: string }>;
  findAll(p: unknown, query?: Record<string, unknown>): Promise<Record<string, unknown>[]>;
};
const model = (name: string) => getEntity(name) as unknown as Model;

/** The space template's own `hideWhere` on the canvas that draws the space (the one over the space's members). */
function spaceCanvasHideWhere(): unknown {
  const found: Record<string, unknown>[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== 'object') return;
    const record = node as Record<string, unknown>;
    const options = (record.props as { seeds?: { options?: Record<string, unknown> } } | undefined)?.seeds?.options;
    const members = options?.members as { id?: { $?: string } } | undefined;
    if (record.type === 'GraphView' && members?.id?.$ === 'spaceSettings.currentSpace.root' && options?.hideWhere)
      found.push(options);
    Object.values(record).forEach(walk);
  };
  walk(coasys.spaceTemplate);
  expect(found).toHaveLength(1);
  const roots: Record<string, unknown> = { navigation: { params: {} } };
  return evaluateExpression(parseExpression((found[0]!.hideWhere as { $: string }).$), {
    root: (name) => ({ bound: name in roots, value: roots[name] }),
    call: (name, args) =>
      listFunctions()
        .find((f) => f.name === name)
        ?.impl(args, { context: {}, stores: {} }),
  });
}

describe.each(reactivityPorts)('the space canvas, under %s', (_name, makePort) => {
  let handle: unknown;
  let ctx: ExpanderContext;
  const disposers: (() => void)[] = [];

  /** What the space canvas draws, as the seed reads it. */
  async function drawn(contains = ['TaskBlock', 'CollectionBlock']): Promise<string[]> {
    const { nodes } = await canvasSeed().seed(
      {
        canvas: CANVAS,
        members: { id: ROOT, via: 'children' },
        contains,
        origin: 'extractedFrom',
        hidden: [CANVAS],
        hideWhere: spaceCanvasHideWhere(),
      },
      ctx,
    );
    return nodes.map((node) => String(node.label)).sort();
  }

  /** A record a pass made: filed under the space, and extracted from the call. */
  async function found(id: string, title: string) {
    await model('TaskBlock').create(handle, { title }, { id, parent: FILED });
    const [call] = await model('CollectionBlock').findAll(handle, { where: { id: CALL } });
    await (call as unknown as { addExtracted(id: string): Promise<void> }).addExtracted(id);
  }

  beforeEach(async () => {
    const ports = createInMemoryBackendPorts(
      { selfId: () => 'did:key:z6Mk' },
      { agent: { id: 'did:key:z6Mk', unlocked: true }, datasets: [{ id: 'ds', name: 'Space' }] },
    );
    handle = (await ports.lifecycle.get('ds'))!.handle;
    const entries = manifestEntries(CORE_MANIFEST);
    const bindings = ports.dataBindings({
      currentDataset: () => handle,
      currentDatasetEntities: () => [],
      profiles: () => [],
      fetchProfile: () => {},
      ephemeral: ports.ephemeral,
    });
    const sources: ReadSources = {
      adapter: bindings.$queryAdapter,
      model: (name) => bindings.$getEntityForDataset?.(name, handle) ?? bindings.$getEntity?.(name),
      union: (names) => bindings.$getEntitiesForDataset?.([...names], handle),
      relations: (name) => {
        const entry = entries.find((e) => e.name === name);
        return new Set(entry ? toEntityShape(entry).relations.map((r) => r.name) : []);
      },
    };
    const host = createGraphDataHost({ sources: () => sources, handle: () => handle });
    ctx = {
      ...host,
      defaultDataset: () => 'ds',
      models: () => entries.map(toEntityShape),
      warn: () => {},
    } as unknown as ExpanderContext;

    await model('CollectionBlock').create(handle, { kind: 'space', title: 'Space' }, { id: ROOT });
    await model('CollectionBlock').create(handle, { kind: 'canvas', title: 'Canvas' }, { id: CANVAS, parent: FILED });
    await model('CollectionBlock').create(handle, { kind: 'call', title: 'Call' }, { id: CALL, parent: FILED });
    await model('TaskBlock').create(handle, { title: 'Note by hand' }, { id: 'note', parent: FILED });
    await found('find-1', 'Find one');
    await found('find-2', 'Find two');
  });

  afterEach(() => {
    testPredictions.clear();
    for (const dispose of disposers.splice(0)) dispose();
  });

  it('draws what a person filed, and none of what the call made', async () => {
    expect(await drawn()).toEqual(['Note by hand']);
  });

  it('draws a record made by hand whose model has a field named origin', async () => {
    // `Template.origin` is the record's own field; no call made it and no relation says where it came from.
    await model('Template').create(
      handle,
      { name: 'Made by hand', origin: 'custom' },
      { id: 'own-origin', parent: FILED },
    );
    expect(await drawn(['TaskBlock', 'CollectionBlock', 'Template'])).toEqual(['Made by hand', 'Note by hand']);
  });

  it('draws a find once it is linked to the space canvas, and only that one', async () => {
    const sessionStore = { me: () => ({ did: 'did:key:z6Mk' }) } as never;
    runTestOperationsAs(sessionStore);
    const context = {
      reactivity: undefined as never,
      toasts: { info: () => 0, success: () => 0, warning: () => 0, error: () => 0 },
      sessionStore,
      datasetStore: {
        currentDataset: () => ({ id: 'ds', handle, name: 'Space' }),
        currentDatasetEntities: () => [],
        currentDatasetEntitiesLoaded: () => true,
        datasets: () => [],
      } as never,
      operations: testOperations,
      runOp: operationRunner(testOperations),
    };
    const reactivity = makePort();
    disposers.push(
      reactivity.root(() => {
        const ctxWithReactivity = { ...context, reactivity };
        const kinds = createRecordKinds({
          ...ctxWithReactivity,
          shapeStore: { spaceDefined: () => [], shapesLoaded: () => true },
        });
        const canvas = createRecordCanvas({
          ...ctxWithReactivity,
          connections: createRecordConnections({ ...ctxWithReactivity, kinds }),
          kinds,
          contentHome: (c) => c,
          interpretation: () => ({ proposals: async () => [] }) as never,
        });
        void canvas.linkToSpaceCanvas(CANVAS, [{ id: 'find-1', entity: 'TaskBlock' }]);
      }),
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await drawn()).toEqual(['Find one', 'Note by hand']);
  });
});
