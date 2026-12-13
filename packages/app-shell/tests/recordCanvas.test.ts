/**
 * The record store's canvas part on its own: a route made and taken away, and a type's colour cleared without
 * making a style for nothing.
 *
 * Run once under each reactivity port, against the in-memory backend holding the canvas.
 */
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import { getEntity } from '@we/entities';
import type { ReactivityPort } from '@we/reactivity';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createRecordCanvas, type RecordCanvas } from '../src/shared/stores/records/canvas';
import { createRecordConnections } from '../src/shared/stores/records/connections';
import { canvasChildren, operationRunner } from '../src/shared/stores/records/context';
import { createRecordKinds } from '../src/shared/stores/records/kinds';
import { reactivityPorts } from './support/engines';
import { runTestOperationsAs, testOperations, testPredictions } from './support/operations';

const CANVAS = 'canvas-1';
type Row = Record<string, unknown> & { id: string };
const model = (name: string) =>
  getEntity(name) as unknown as {
    create(p: unknown, data: Record<string, unknown>, options?: Record<string, unknown>): Promise<Row>;
    findAll(p: unknown, query?: Record<string, unknown>): Promise<Row[]>;
  };

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  let reactivity: ReactivityPort;
  const disposers: (() => void)[] = [];
  let handle: unknown;
  let errors: string[];

  function build(): RecordCanvas {
    const sessionStore = { me: () => ({ did: 'did:key:z6Mk' }) } as never;
    runTestOperationsAs(sessionStore);
    let canvas!: RecordCanvas;
    disposers.push(
      reactivity.root(() => {
        const context = {
          reactivity,
          toasts: { info: () => 0, success: () => 0, warning: () => 0, error: (m: string) => errors.push(m) },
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
        const kinds = createRecordKinds({
          ...context,
          shapeStore: { spaceDefined: () => [], shapesLoaded: () => true },
        });
        const connections = createRecordConnections({ ...context, kinds });
        canvas = createRecordCanvas({ ...context, connections, contentHome: (c) => c });
      }),
    );
    return canvas;
  }

  beforeEach(async () => {
    reactivity = makePort();
    errors = [];
    const ports = createInMemoryBackendPorts(
      { selfId: () => 'did:key:z6Mk' },
      { agent: { id: 'did:key:z6Mk', unlocked: true }, datasets: [{ id: 'ds-canvas', name: 'Canvas' }] },
    );
    handle = (await ports.lifecycle.get('ds-canvas'))!.handle;
    await model('CollectionBlock').create(handle, { kind: 'canvas' }, { id: CANVAS });
  });

  afterEach(() => {
    testPredictions.clear();
    for (const dispose of disposers.splice(0)) dispose();
  });

  it('makes a route for a bend, and takes it away when the line is straightened', async () => {
    const canvas = build();
    const routes = () => model('EdgeRoute').findAll(handle, { parent: canvasChildren(CANVAS) });
    await canvas.rerouteOnCanvas(CANVAS, { recordId: 'c1', points: [{ along: 0.5, across: 0.2 }] });
    expect(await routes()).toHaveLength(1);
    await canvas.rerouteOnCanvas(CANVAS, { recordId: 'c1', points: [] });
    expect(await routes()).toHaveLength(0);
  });

  it('clears a type’s colour without making a style where there was none', async () => {
    build();
    const styles = () => model('TypeStyle').findAll(handle, { parent: canvasChildren(CANVAS) });
    const color = (value: string) =>
      testOperations.invoke(
        'core.colorCanvasType',
        { canvas: CANVAS, nodeType: 'TaskBlock', color: value },
        { dataset: handle },
      );
    await color('');
    expect(await styles()).toEqual([]);
    await color('#f00');
    expect((await styles()).map((row) => row.color)).toEqual(['#f00']);
    // Taken away again, the style keeps saying so: an empty colour cannot be stored.
    await color('');
    expect((await styles()).map((row) => row.color)).toEqual(['we:unset']);
  });
});
