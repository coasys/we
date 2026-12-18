/**
 * The record store composed whole, as `composeStores` builds it, under each reactivity port: no part
 * reads a later one while the store is being built, every part's members are on the one store, and
 * where content made on a canvas lives is what the space store lends — until the lender takes it back.
 */
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import { type ContentBlock, registerCoreBlocks } from '@we/block-shared';
import { getEntity } from '@we/entities';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { createRecordStore, type RecordStore } from '../src/shared/stores/RecordStore';
import { reactivityPorts } from './support/engines';
import { runTestOperationsAs, testOperations } from './support/operations';

const ME = 'did:key:z6MkRecordComposition';
runTestOperationsAs({ me: () => ({ did: ME }) });
const CANVAS = 'canvas-1';
const HOME = 'space-root';

type Row = Record<string, unknown> & { id: string };
const model = (name: string) =>
  getEntity(name) as unknown as {
    create(p: unknown, data: Record<string, unknown>, options?: Record<string, unknown>): Promise<Row>;
    findAll(p: unknown, query?: Record<string, unknown>): Promise<Row[]>;
  };
const childrenOf = (id: string) => ({ parent: { id, relation: 'children', entity: 'CollectionBlock' } });
const paragraph = (text: string): ContentBlock => ({ _type: 'block', text });

beforeAll(() => registerCoreBlocks());

describe.each(reactivityPorts)('under %s', (_name, makePort) => {
  const disposers: (() => void)[] = [];
  let handle: unknown;

  beforeEach(async () => {
    const ports = createInMemoryBackendPorts(
      { selfId: () => ME },
      { agent: { id: ME, unlocked: true }, datasets: [{ id: 'ds-records', name: 'Records' }] },
    );
    handle = (await ports.lifecycle.get('ds-records'))!.handle;
    await model('CollectionBlock').create(handle, { kind: 'canvas' }, { id: CANVAS });
    await model('CollectionBlock').create(handle, { kind: 'space' }, { id: HOME });
  });

  afterEach(() => {
    for (const dispose of disposers.splice(0)) dispose();
  });

  function build(): RecordStore {
    const reactivity = makePort();
    let store!: RecordStore;
    disposers.push(
      reactivity.root(() => {
        store = createRecordStore({
          operations: testOperations,
          reactivity,
          toasts: { info: () => 0, success: () => 0, warning: () => 0, error: () => 0 },
          sessionStore: { me: () => ({ did: ME }) } as never,
          datasetStore: {
            currentDataset: () => ({ id: 'ds-records', handle, name: 'Records' }),
            currentDatasetEntities: () => [],
            currentDatasetEntitiesLoaded: () => true,
            datasets: () => [],
          } as never,
          shapeStore: { spaceDefined: () => [], shapesLoaded: () => true },
        });
      }),
    );
    return store;
  }

  /** A card composed onto the canvas, as the canvas's note composer makes one. */
  const compose = (store: RecordStore, text: string) =>
    store.createCardOnCanvas([paragraph(text)], { canvas: CANVAS, at: { x: 40, y: 40 } });

  const cardsIn = async (id: string) =>
    (await model('CollectionBlock').findAll(handle, childrenOf(id))).filter((row) => row.kind === 'card');

  it('builds whole, with every part’s members on the one store', () => {
    const store = build();
    for (const member of [
      'creatable', // the catalog
      'anchorOnCanvas', // the canvas
      'linkToSpaceCanvas', // the canvas, linking a call's cards to the space's
      'arrangeOnTree', // the tree
      'dropOnCanvas', // drops
      'provideContentHomes',
      'provideVocabularies',
    ] as const) {
      expect(store[member], member).toBeTypeOf('function');
    }
  });

  it('makes a card on a canvas in the canvas itself while nothing lends a home', async () => {
    const store = build();
    await compose(store, 'On the canvas');
    expect(await cardsIn(CANVAS)).toHaveLength(1);
    const placed = await model('Placement').findAll(handle, childrenOf(CANVAS));
    expect(placed.map((row) => [row.x, row.y])).toEqual([[40, 40]]);
  });

  it('puts a canvas’s content where it is lent to, and stops once the lender takes it back', async () => {
    const store = build();
    const takeBack = store.provideContentHomes({
      forCanvas: (canvas) => (canvas === CANVAS ? HOME : canvas),
      root: () => HOME,
    });
    await compose(store, 'Drawn on the space canvas');
    expect(await cardsIn(HOME)).toHaveLength(1);
    expect(await cardsIn(CANVAS)).toHaveLength(0);

    takeBack();
    await compose(store, 'After');
    expect(await cardsIn(HOME)).toHaveLength(1);
    expect(await cardsIn(CANVAS)).toHaveLength(1);
  });
});
