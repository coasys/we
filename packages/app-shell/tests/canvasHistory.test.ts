/**
 * Undoing what this agent did to a canvas.
 *
 * The data layer here is the in-memory backend holding `Placement` rows, because what is being tested is the
 * round trip through it: a move records where the card *was*, an undo writes that back, and a peer
 * who has moved the card in between is left alone. None of that is observable from the history
 * package on its own — it holds closures, and these are the closures.
 *
 * The rule under test is the one that makes undo safe on a shared, last-write-wins data layer:
 * **an undo is a new forward write, guarded by what it expects to find.** Not a rollback, and never
 * a snapshot of the whole canvas.
 */
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import { getEntity } from '@we/entities';
import type { ReactivityPort } from '@we/reactivity';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const CANVAS = 'canvas-1';

type Row = Record<string, unknown> & { id: string };
type Model = {
  create(p: unknown, data: Record<string, unknown>, options?: Record<string, unknown>): Promise<Row>;
  findAll(p: unknown, query?: Record<string, unknown>): Promise<Row[]>;
  findOne(p: unknown, query: Record<string, unknown>): Promise<Row | null>;
  update(p: unknown, id: string, data: Record<string, unknown>): Promise<unknown>;
};
const model = (name: string) => getEntity(name) as unknown as Model;

/*
  The in-memory backend, the reference, holds the placements: the canvas writes are declared
  operations run by the real runner, so a stand-in would only test itself.
*/
let handle: unknown;
const datasetStub = {
  currentDataset: () => ({ id: 'ds', handle, name: 'Space' }),
  datasets: () => [],
  personalDataset: () => null,
  currentDatasetEntities: () => [],
  currentDatasetEntitiesLoaded: () => true,
};

/*
  The decision `bringOne` delegates to, stubbed so `dropOnCanvas`'s "from another space" branch
  actually reaches its placement. Without it the branch returns null and the test below would pass
  because nothing happened at all, which is the sort of green that means nothing.
*/
vi.mock('../src/shared/bringIn', () => ({
  bringIn: async () => ({ id: 'brought-1', entity: 'TaskBlock', mode: 'copy', from: '' }),
}));

const sessionStub = { me: () => ({ did: 'did:key:z6Mk' }) };
const shapeStub = {
  spaceDefined: () => [],
  shapesLoaded: () => true,
};

import { canvasDelete, canvasEditing, canvasUndoKey, inspectorPanel } from '@we/template-kit';

import { createHistoryStore } from '../src/shared/stores/HistoryStore';
import { createRecordStore, type RecordStore } from '../src/shared/stores/RecordStore';
import { reactivityPorts } from './support/engines';
import { runTestOperationsAs, testOperations } from './support/operations';

runTestOperationsAs(sessionStub);

/*
  Run once under each engine (Solid, the test port, Vue). Each store is built in a root of its own
  and disposed after its case.
*/
let reactivity: ReactivityPort;
const disposers: (() => void)[] = [];

/** What the store says aloud, kept so a case can ask what was said. */
const toasts = {
  info: (_message: string) => undefined as unknown,
  success: (_message: string) => undefined as unknown,
  warning: (_message: string) => undefined as unknown,
  error: (_message: string) => undefined as unknown,
};

function mount(): RecordStore {
  let store!: RecordStore;
  disposers.push(
    reactivity.root(() => {
      store = createRecordStore({
        operations: testOperations,
        reactivity,
        toasts,
        datasetStore: datasetStub as never,
        sessionStore: sessionStub as never,
        shapeStore: shapeStub as never,
      });
    }),
  );
  return store;
}

beforeEach(async () => {
  const ports = createInMemoryBackendPorts(
    { selfId: () => 'did:key:z6Mk' },
    { agent: { id: 'did:key:z6Mk', unlocked: true }, datasets: [{ id: 'ds-canvas', name: 'Canvas' }] },
  );
  handle = (await ports.lifecycle.get('ds-canvas'))!.handle;
  await model('CollectionBlock').create(handle, { kind: 'canvas' }, { id: CANVAS });
});

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  beforeEach(() => {
    reactivity = makePort();
  });
  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
  });

  describe('deleting records', () => {
    /** A delete as every caller makes one, with the record store's work around it registered. */
    const deleteAll = (store: ReturnType<typeof mount>, records: { entity: string; id: string }[]) => {
      for (const [name, steps] of Object.entries(store.hostSteps))
        disposers.push(testOperations.hostSteps(name, steps));
      return testOperations.invoke('core.deleteRecords', { records }, { dataset: handle });
    };

    it('deletes every record in the list', async () => {
      const store = mount();
      await model('TaskBlock').create(handle, { title: 'One' }, { id: 'r1' });
      await model('EventBlock').create(handle, { title: 'Two', startDate: '2026-11-24' }, { id: 'r2' });

      await deleteAll(store, [
        { id: 'r1', entity: 'TaskBlock' },
        { id: 'r2', entity: 'EventBlock' },
      ]);

      expect(await model('TaskBlock').findOne(handle, { where: { id: 'r1' } })).toBeNull();
      expect(await model('EventBlock').findOne(handle, { where: { id: 'r2' } })).toBeNull();
    });
  });
});

/*
  The canvas's undo is a key in the history contract (`canvas:<id>`), recorded by the operations its
  gestures invoke. Deleting a card is not undoable, so the delete must leave that key empty: an entry
  about the card it deleted would be popped by the next undo, refused, and nothing would change.
*/
describe('deleting from a canvas, and its undo', () => {
  const editing = canvasEditing({ canvas: CANVAS, onReview: [] });
  const KEY = `canvas:${CANVAS}`;

  it('deletes under the canvas’s own undo key', () => {
    const press = JSON.stringify(editing.onDeleteSelection);
    expect(press).toContain('"$invoke":"ops.core.deleteRecords"');
    expect(press).toContain(`history: ${canvasUndoKey(CANVAS)}`);
    expect(press).not.toContain('recordStore.deleteRecords');
    expect(JSON.stringify(editing.onSelectionAction)).toContain(`history: ${canvasUndoKey(CANVAS)}, label: 'delete'`);
  });

  it('deletes a card from its own menu under the same key', () => {
    const menu = JSON.stringify(editing.onNodeAction);
    expect(menu).toContain(`history: ${canvasUndoKey(CANVAS)}, label: 'delete'`);
    expect(menu).not.toContain('record.delete');
  });

  it('deletes from an inspector beside the canvas under its key, when given the canvas’s delete', () => {
    const beside = JSON.stringify(inspectorPanel({ deleteRecords: canvasDelete(CANVAS) }));
    expect(beside).toContain(`history: ${canvasUndoKey(CANVAS)}, label: 'delete'`);
    expect(beside).not.toContain('"$invoke":"record.delete"');
    // An inspector on its own still deletes the record directly.
    expect(JSON.stringify(inspectorPanel())).toContain('"$invoke":"record.delete"');
  });

  it('deletes through the one operation while the canvas is a tree too, whose undo the host forgets after it', () => {
    const tree = JSON.stringify(
      canvasEditing({ canvas: CANVAS, onReview: [], treeOn: 'local.tree' }).onDeleteSelection,
    );
    expect(tree).not.toContain('recordStore.deleteRecords');
    expect(tree).toContain('ops.core.deleteRecords');
  });

  it('leaves nothing to undo once a card a move named is deleted', async () => {
    const reactivity = reactivityPorts[0][1]();
    let history!: ReturnType<typeof createHistoryStore>;
    const dispose = reactivity.root(() => {
      history = createHistoryStore({
        reactivity,
        operations: testOperations,
        toasts: { info: () => undefined },
        datasetStore: {
          datasets: () => [{ id: 'ds', handle }] as never,
          currentDataset: () => ({ id: 'ds', handle }) as never,
        },
        sessionStore: sessionStub as never,
      });
    });
    const run = async (name: string, params: Record<string, unknown>) => {
      const recordUndo = history.recorder({ owner: 'template:t', key: KEY }, { dataset: handle }, name);
      await testOperations.invoke(name, params, { dataset: handle, ...(recordUndo ? { recordUndo } : {}) });
    };
    const full = history.fullKey('template:t', KEY, handle);
    await model('TaskBlock').create(handle, { title: 'One' }, { id: 'card-1' });

    await run('core.placeCards', { canvas: CANVAS, cards: [{ node: 'card-1', nodeType: 'TaskBlock', x: 10, y: 20 }] });
    expect(history.of()[full]?.canUndo).toBe(true);

    await run('core.deleteRecords', { records: [{ entity: 'TaskBlock', id: 'card-1' }] });
    expect(history.of()[full]?.canUndo ?? false).toBe(false);
    dispose();
  });
});
