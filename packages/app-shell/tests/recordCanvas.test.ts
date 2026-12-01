/**
 * The record store's canvas part on its own: a card's look drawn before its write lands and never
 * when the write will fail, a look previewed with nothing written, a move undone, a route made and taken away, and a type's colour cleared without
 * making a style for nothing.
 *
 * Run once under each reactivity port, against the in-memory backend holding the canvas.
 */
import { createInMemoryBackendPorts, runInMemoryTransaction } from '@we/backend-inmemory';
import type { LivePage, LiveQuery } from '@we/backend-shared';
import {
  getEntity,
  Placement,
  registerEntityWriteCheck,
  registerTransactionRunner,
  withPredictions,
} from '@we/entities';
import type { ReactivityPort } from '@we/reactivity';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createRecordCanvas, type RecordCanvas } from '../src/shared/stores/records/canvas';
import { createRecordConnections } from '../src/shared/stores/records/connections';
import { canvasChildren, operationRunner } from '../src/shared/stores/records/context';
import { createRecordKinds } from '../src/shared/stores/records/kinds';
import { reactivityPorts } from './support/engines';
import { testOperations, testPredictions } from './support/operations';

/** Ask this check before every write, in place of the one this file registered before. */
let releaseWriteCheck = (): void => {};
const useWriteCheck = (check: Parameters<typeof registerEntityWriteCheck>[0]): void => {
  releaseWriteCheck();
  releaseWriteCheck = registerEntityWriteCheck(check);
};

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
          runOp: operationRunner(sessionStore, testOperations),
        };
        const kinds = createRecordKinds({
          ...context,
          shapeStore: { spaceShapes: () => [], shapesLoaded: () => true },
        });
        const connections = createRecordConnections({ ...context, kinds });
        canvas = createRecordCanvas({ ...context, connections, contentHome: (c) => c });
      }),
    );
    return canvas;
  }

  const placements = () => model('Placement').findAll(handle, { parent: canvasChildren(CANVAS) });
  const predicted = () => testPredictions.for(handle).flatMap((prediction) => prediction.writes);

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
    releaseWriteCheck();
    testPredictions.clear();
    for (const dispose of disposers.splice(0)) dispose();
  });

  it('draws a colour from the gesture, before the write lands', async () => {
    const canvas = build();
    await canvas.placeOnCanvas(CANVAS, 'n1', 'TaskBlock', 10, 10);
    // The write lands when told, as one does after a round trip.
    let land!: () => void;
    const landed = new Promise<void>((resolve) => (land = resolve));
    registerTransactionRunner((ds, fn) => landed.then(() => runInMemoryTransaction(ds, fn)));
    disposers.push(() => registerTransactionRunner(runInMemoryTransaction));
    const writing = canvas.setCardStyle(CANVAS, 'n1', 'color', 'red');
    const recoloured = () => predicted().some((write) => write.kind === 'edit');
    for (let i = 0; i < 40 && !recoloured(); i++) await new Promise((r) => setTimeout(r, 0));
    expect(predicted()).toContainEqual(expect.objectContaining({ kind: 'edit', fields: { color: 'red' } }));
    land();
    await writing;
    expect((await placements())[0].color).toBe('red');
  });

  /** A live read of the canvas's placements, as `GraphHost` reads them: the canvas's previews over the predictions. */
  function canvasRead(canvas: RecordCanvas, previewed = true) {
    type Query = { query: (d: unknown, q: object) => LiveQuery<LivePage<Row>> };
    const reads = (previewed
      ? withPredictions(canvas.canvasPreviews, Placement, ['Placement'])
      : Placement) as unknown as Query;
    const live = reads.query(handle, { parent: canvasChildren(CANVAS) });
    const seen: Row[][] = [];
    const stop = live.subscribe((s) => void (s.data && seen.push(s.data.results)));
    disposers.push(() => {
      stop();
      live.dispose();
    });
    return { live, seen, shown: () => seen[seen.length - 1] ?? [] };
  }
  const settle = async (until: () => boolean) => {
    for (let i = 0; i < 50 && !until(); i++) await new Promise((r) => setTimeout(r, 0));
  };

  it('previews a colour on the canvas alone, writing nothing', async () => {
    const canvas = build();
    await canvas.placeOnCanvas(CANVAS, 'n1', 'TaskBlock', 10, 10);
    const onCanvas = canvasRead(canvas);
    const elsewhere = canvasRead(canvas, false);
    await onCanvas.live.first;
    await elsewhere.live.first;
    canvas.previewCardStyle('n1', 'color', 'blue');
    canvas.previewCardStyle('n1', 'rotation', 15);
    canvas.previewCardStyle('n1', 'color', 'green');
    await settle(() => onCanvas.shown()[0]?.color === 'green' && onCanvas.shown()[0]?.rotation === 15);
    // Each field its own preview, and the newest of one field replacing the last.
    expect(onCanvas.shown()[0]).toMatchObject({ color: 'green', rotation: 15 });
    // Nothing else reads it: not the stand-ins, not the predictions, not the data.
    expect(elsewhere.shown()[0].color).not.toBe('green');
    expect(predicted().filter((write) => write.kind === 'edit')).toEqual([]);
    expect((await placements())[0].color).not.toBe('green');
    // Written, the colour is the data's, and its preview has nothing left to stand in for.
    await canvas.setCardStyle(CANVAS, 'n1', 'color', 'green');
    expect((await placements())[0].color).toBe('green');
  });

  it('goes from a previewed colour to the written one with no frame of the old colour, on a card placed twice', async () => {
    const canvas = build();
    await canvas.placeOnCanvas(CANVAS, 'n1', 'TaskBlock', 10, 10);
    // A second placement of the same card, as a peer's concurrent drop leaves one.
    await model('Placement').create(
      handle,
      { node: 'n1', nodeType: 'TaskBlock', x: 50, y: 50 },
      { parent: canvasChildren(CANVAS) },
    );
    const onCanvas = canvasRead(canvas);
    await onCanvas.live.first;
    await settle(() => onCanvas.shown().length === 2);
    expect(onCanvas.shown()).toHaveLength(2);
    canvas.previewCardStyle('n1', 'color', 'red');
    await settle(() => onCanvas.shown().every((row) => row.color === 'red'));
    expect(onCanvas.shown().map((row) => row.color)).toEqual(['red', 'red']);
    // The write lands when told, as one does after a round trip.
    let land!: () => void;
    const landed = new Promise<void>((resolve) => (land = resolve));
    registerTransactionRunner((ds, fn) => landed.then(() => runInMemoryTransaction(ds, fn)));
    disposers.push(() => registerTransactionRunner(runInMemoryTransaction));
    const from = onCanvas.seen.length;
    const writing = canvas.setCardStyle(CANVAS, 'n1', 'color', 'red');
    await settle(() => predicted().length > 0);
    land();
    await writing;
    await settle(() => onCanvas.shown().length === 1);
    // Every frame after the commit shows red wherever the card is drawn: the preview, then the prediction, then the row.
    for (const frame of onCanvas.seen.slice(from)) for (const row of frame) expect(row.color).toBe('red');
    expect((await placements()).map((row) => row.color)).toEqual(['red']);
  });

  it('lets go of a look whose write failed, and says so', async () => {
    const canvas = build();
    await canvas.placeOnCanvas(CANVAS, 'n1', 'TaskBlock', 10, 10);
    useWriteCheck((write) => {
      if (write.entity === 'Placement' && write.kind === 'edit')
        throw Object.assign(new Error('refused'), { name: 'PolicyRefusal' });
    });
    await canvas.setCardStyle(CANVAS, 'n1', 'color', 'red');
    expect(predicted().filter((write) => write.kind === 'edit')).toEqual([]);
    expect(errors).toEqual(['Could not save that.']);
    expect(canvas.canvasHistory().canUndo).toBe(true); // the placement, not the failed colour
  });

  it('undoes a move as one entry, and records none for a move the data refused', async () => {
    const canvas = build();
    await canvas.placeOnCanvas(CANVAS, 'n1', 'TaskBlock', 10, 10);
    await canvas.dragOnCanvas(CANVAS, { recordId: 'n1', recordType: 'TaskBlock', x: 400, y: 300 });
    await canvas.undoCanvas(CANVAS);
    expect((await placements()).map((row) => [row.x, row.y])).toEqual([[10, 10]]);
    await canvas.dragOnCanvas(CANVAS, { recordId: 'n1', recordType: 'TaskBlock', x: 5, y: 5, opened: true });
    expect(canvas.canvasHistory().canRedo).toBe(true);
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
    const canvas = build();
    const styles = () => model('TypeStyle').findAll(handle, { parent: canvasChildren(CANVAS) });
    await canvas.setTypeColor(CANVAS, 'TaskBlock', '');
    expect(await styles()).toEqual([]);
    await canvas.setTypeColor(CANVAS, 'TaskBlock', { detail: '#f00' });
    expect((await styles()).map((row) => row.color)).toEqual(['#f00']);
    expect(errors).toEqual([]);
  });
});
