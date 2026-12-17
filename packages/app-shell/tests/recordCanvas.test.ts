/**
 * The record store's canvas part on its own: a route made and taken away, and a type's colour cleared without
 * making a style for nothing.
 *
 * Run once under each reactivity port, against the in-memory backend holding the canvas.
 */
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import type * as EntitiesModule from '@we/entities';
import { getEntity } from '@we/entities';
import type { ReactivityPort } from '@we/reactivity';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createRecordCanvas, type RecordCanvas } from '../src/shared/stores/records/canvas';
import { createRecordConnections } from '../src/shared/stores/records/connections';
import { canvasChildren, operationRunner } from '../src/shared/stores/records/context';
import { createRecordKinds } from '../src/shared/stores/records/kinds';
import { reactivityPorts } from './support/engines';
import { runTestOperationsAs, testOperations, testPredictions } from './support/operations';

/*
  What the placements of the call's own canvas read as, where a test needs a shape the in-memory backend
  never answers (a node as a bare URI). Everything else reads through.
*/
const answered = vi.hoisted(() => ({ call: undefined as unknown[] | undefined }));
vi.mock('@we/entities', async (original) => {
  const entities = await original<typeof EntitiesModule>();
  const Placement = new Proxy(entities.Placement, {
    get: (target, key, receiver) =>
      key === 'findAll'
        ? (handle: unknown, query?: { parent?: { id?: string } }) =>
            query?.parent?.id === 'call-1' && answered.call
              ? Promise.resolve(answered.call)
              : target.findAll(handle as never, query as never)
        : Reflect.get(target, key, receiver),
  });
  return { ...entities, Placement };
});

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
  let told: string[];

  /** What the executor of each dataset holds as staged, by dataset handle; asked by the write. */
  /** Whether the record catalog reports its lists whole. */
  let loaded: boolean;
  let staged: (dataset: unknown) => Promise<{ id: string; kind: string }[]>;

  function build(): RecordCanvas {
    const sessionStore = { me: () => ({ did: 'did:key:z6Mk' }) } as never;
    runTestOperationsAs(sessionStore);
    let canvas!: RecordCanvas;
    disposers.push(
      reactivity.root(() => {
        const context = {
          reactivity,
          toasts: {
            info: (m: string) => told.push(m),
            success: (m: string) => told.push(m),
            warning: () => 0,
            error: (m: string) => errors.push(m),
          },
          sessionStore,
          datasetStore: {
            currentDataset: () => ({ id: 'ds', handle, name: 'Space' }),
            currentDatasetEntities: () => [],
            currentDatasetEntitiesLoaded: () => loaded,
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
        canvas = createRecordCanvas({
          ...context,
          connections,
          kinds,
          contentHome: (c) => c,
          interpretation: () => ({ proposals: (dataset: unknown) => staged(dataset) }) as never,
        });
      }),
    );
    return canvas;
  }

  beforeEach(async () => {
    reactivity = makePort();
    errors = [];
    told = [];
    staged = async () => [];
    loaded = true;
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

  describe('linking records to the space canvas', () => {
    const placements = (id: string) => model('Placement').findAll(handle, { parent: canvasChildren(id) });
    const goal = (id: string) => ({ id, entity: 'TaskBlock' });

    // A record is linked only while it exists: these are the ones the tests name.
    beforeEach(async () => {
      for (const id of ['a', 'b', 'c']) await model('TaskBlock').create(handle, { title: id }, { id });
    });

    it('puts each record on the canvas at a free spot, once, and says how many', async () => {
      const canvas = build();
      expect(await canvas.linkToSpaceCanvas(CANVAS, [goal('a'), goal('b'), goal('a')])).toEqual({
        added: 2,
        skipped: 0,
      });
      const rows = await placements(CANVAS);
      expect(rows.map((row) => row.node).sort()).toEqual(['a', 'b']);
      const spots = rows.map((row) => `${row.x},${row.y}`);
      expect(new Set(spots).size).toBe(2);
      expect(told).toEqual(['Linked 2 cards to the space canvas.']);
    });

    it('says it in the singular for one card', async () => {
      const canvas = build();
      await canvas.linkToSpaceCanvas(CANVAS, [goal('a')]);
      expect(told).toEqual(['Linked 1 card to the space canvas.']);
    });

    it('leaves a record already on the canvas where it is, and puts new ones clear of it', async () => {
      const canvas = build();
      await canvas.writePlacement(CANVAS, 'a', 'TaskBlock', 500, 300);
      expect(await canvas.linkToSpaceCanvas(CANVAS, [goal('a'), goal('b')])).toEqual({ added: 1, skipped: 0 });
      const rows = await placements(CANVAS);
      const a = rows.find((row) => row.node === 'a')!;
      const b = rows.find((row) => row.node === 'b')!;
      expect([a.x, a.y]).toEqual([500, 300]);
      expect(Number(b.y)).toBeGreaterThan(300);
      expect(told).toEqual(['Linked 1 card to the space canvas.']);
    });

    it('writes nothing, and says so, when every record is already there', async () => {
      const canvas = build();
      await canvas.writePlacement(CANVAS, 'a', 'TaskBlock', 10, 10);
      expect(await canvas.linkToSpaceCanvas(CANVAS, [goal('a')])).toEqual({ added: 0, skipped: 0 });
      expect(await placements(CANVAS)).toHaveLength(1);
      expect(told).toEqual(['Those are already on the space canvas.']);
    });

    it('leaves a record that is still a suggestion off, whatever the caller thought, and says how many wait', async () => {
      const canvas = build();
      // Staged since the card was drawn: only the write can know.
      staged = async () => [
        { id: 'b', kind: 'create' },
        { id: 'c', kind: 'create' },
      ];
      expect(await canvas.linkToSpaceCanvas(CANVAS, [goal('a'), goal('b'), goal('c')])).toEqual({
        added: 1,
        skipped: 2,
      });
      expect((await placements(CANVAS)).map((row) => row.node)).toEqual(['a']);
      expect(told).toEqual(['Linked 1 card to the space canvas. 2 suggestions wait for review.']);
    });

    it('links nothing when every record is a suggestion', async () => {
      const canvas = build();
      staged = async () => [{ id: 'a', kind: 'create' }];
      expect(await canvas.linkToSpaceCanvas(CANVAS, [goal('a')])).toEqual({ added: 0, skipped: 1 });
      expect(await placements(CANVAS)).toHaveLength(0);
      expect(told).toEqual(['Nothing linked. 1 suggestion waits for review.']);
    });

    it('links a record a pass only suggested changing: it is an agreed record', async () => {
      const canvas = build();
      staged = async () => [{ id: 'a', kind: 'update' }];
      expect(await canvas.linkToSpaceCanvas(CANVAS, [goal('a')])).toEqual({ added: 1, skipped: 0 });
    });

    it('asks the dataset the canvas is in, and no other', async () => {
      const canvas = build();
      const asked: unknown[] = [];
      staged = async (dataset) => {
        asked.push(dataset);
        return [];
      };
      await canvas.linkToSpaceCanvas(CANVAS, [goal('a')]);
      expect(asked).toEqual([handle]);
    });

    it('links nothing, and says so, when the suggestions cannot be read', async () => {
      const canvas = build();
      staged = async () => {
        throw new Error('executor unavailable');
      };
      expect(await canvas.linkToSpaceCanvas(CANVAS, [goal('a')])).toEqual({ added: 0, skipped: 0 });
      expect(await placements(CANVAS)).toHaveLength(0);
      expect(told).toEqual([]);
      expect(errors).toEqual(['Could not check which of those are still suggestions, so none were linked.']);
    });

    describe('a whole call', () => {
      const CALL = 'call-1';
      /** A record the call extracted: a `TaskBlock` the call's `extracted` holds. */
      const extracted = async (id: string, entity = 'TaskBlock', data: Record<string, unknown> = {}) =>
        model(entity).create(handle, data, {
          id,
          parent: { id: CALL, relation: 'extracted', entity: 'CollectionBlock' },
        });

      beforeEach(async () => {
        await model('CollectionBlock').create(handle, { kind: 'call' }, { id: CALL });
      });

      it('links every record the call extracted, past what a screen reads in one page', async () => {
        const canvas = build();
        const ids = Array.from({ length: 320 }, (_, i) => `f${i}`);
        for (const id of ids) await extracted(id);
        const answer = await canvas.linkCallToSpaceCanvas(CANVAS, CALL);
        expect(answer).toEqual({ added: 320, skipped: 0 });
        expect((await placements(CANVAS)).map((row) => row.node).sort()).toEqual([...ids].sort());
        expect(told).toEqual(['Linked 320 cards to the space canvas.']);
      }, 60_000);

      it('adds what is placed on the call’s own canvas, once, and never a place', async () => {
        const canvas = build();
        await extracted('f1');
        await extracted('ch', 'CollectionBlock', { kind: 'channel' });
        await model('TaskBlock').create(handle, { title: 'p' }, { id: 'p1' });
        await canvas.writePlacement(CALL, 'f1', 'TaskBlock', 0, 0);
        await canvas.writePlacement(CALL, 'p1', 'TaskBlock', 10, 10);
        await canvas.writePlacement(CALL, 'ch', 'CollectionBlock', 20, 20);
        const answer = await canvas.linkCallToSpaceCanvas(CANVAS, CALL);
        expect(answer).toEqual({ added: 2, skipped: 0 });
        expect((await placements(CANVAS)).map((row) => row.node).sort()).toEqual(['f1', 'p1']);
      });

      it('leaves off what is still a suggestion, read at the write, and says so', async () => {
        const canvas = build();
        for (const id of ['x', 'y', 'z']) await extracted(id);
        staged = async () => [
          { id: 'y', kind: 'create' },
          { id: 'z', kind: 'create' },
        ];
        expect(await canvas.linkCallToSpaceCanvas(CANVAS, CALL)).toEqual({ added: 1, skipped: 2 });
        expect((await placements(CANVAS)).map((row) => row.node)).toEqual(['x']);
        expect(told).toEqual(['Linked 1 card to the space canvas. 2 suggestions wait for review.']);
      });

      it('reads only the dataset the canvas is in', async () => {
        const canvas = build();
        await extracted('x');
        const asked: unknown[] = [];
        staged = async (dataset) => {
          asked.push(dataset);
          return [];
        };
        await canvas.linkCallToSpaceCanvas(CANVAS, CALL);
        expect(asked).toEqual([handle]);
      });

      it('keeps a placement whose node is a bare URI or has no stored type, and never a bare place', async () => {
        const canvas = build();
        // The call's placements as AD4M can answer them: the node a bare URI, or a type the row never stored.
        answered.call = [
          { id: 'r1', nodeType: 'TaskBlock', node: 'x' },
          { id: 'r2', nodeType: '', node: { id: 'y', __subjectClass: 'TaskBlock' } },
          { id: 'r3', nodeType: '', node: { id: 'w' } },
          { id: 'r4', nodeType: 'CollectionBlock', node: { id: 'ch', kind: 'channel' } },
        ];
        for (const id of ['x', 'y']) await model('TaskBlock').create(handle, { title: id }, { id });
        const answer = await canvas.linkCallToSpaceCanvas(CANVAS, CALL);
        expect(answer).toEqual({ added: 2, skipped: 0 });
        expect((await placements(CANVAS)).map((row) => row.node).sort()).toEqual(['x', 'y']);
        answered.call = undefined;
      });
    });

    describe('what is not there to link to or from', () => {
      it('says a space has no canvas, and writes nothing, whichever link asks', async () => {
        const canvas = build();
        expect(await canvas.linkToSpaceCanvas('', [goal('a')])).toEqual({ added: 0, skipped: 0 });
        expect(await canvas.linkCallToSpaceCanvas('', 'call-1')).toEqual({ added: 0, skipped: 0 });
        expect(told).toEqual(['This space has no canvas to link to.', 'This space has no canvas to link to.']);
        expect(await placements(CANVAS)).toHaveLength(0);
      });

      it('links nothing while the record catalog is still loading', async () => {
        loaded = false;
        const canvas = build();
        await model('CollectionBlock').create(handle, { kind: 'call' }, { id: 'call-1' });
        expect(await canvas.linkCallToSpaceCanvas(CANVAS, 'call-1')).toEqual({ added: 0, skipped: 0 });
        expect(told).toEqual(['This space’s record types are still loading. Try again in a moment.']);
      });

      it('counts a record deleted since it was selected as neither added nor skipped', async () => {
        const canvas = build();
        staged = async () => [{ id: 'c', kind: 'create' }];
        const gone = { id: 'gone', entity: 'TaskBlock' };
        expect(await canvas.linkToSpaceCanvas(CANVAS, [goal('a'), goal('c'), gone])).toEqual({ added: 1, skipped: 1 });
        expect((await placements(CANVAS)).map((row) => row.node)).toEqual(['a']);
        expect(told).toEqual(['Linked 1 card to the space canvas. 1 suggestion waits for review.']);
      });

      it('says so when every record selected has been deleted', async () => {
        const canvas = build();
        expect(await canvas.linkToSpaceCanvas(CANVAS, [{ id: 'gone', entity: 'TaskBlock' }])).toEqual({
          added: 0,
          skipped: 0,
        });
        expect(told).toEqual(['Those records are no longer there.']);
        expect(await placements(CANVAS)).toHaveLength(0);
      });
    });

    it('takes nothing off where the records came from: another canvas keeps its placement', async () => {
      const canvas = build();
      await model('CollectionBlock').create(handle, { kind: 'canvas' }, { id: 'call-canvas' });
      await canvas.writePlacement('call-canvas', 'a', 'TaskBlock', 40, 40);
      await canvas.linkToSpaceCanvas(CANVAS, [goal('a')]);
      expect((await placements('call-canvas')).map((row) => row.node)).toEqual(['a']);
      expect((await placements(CANVAS)).map((row) => row.node)).toEqual(['a']);
    });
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
