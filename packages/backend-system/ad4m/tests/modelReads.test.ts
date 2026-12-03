/**
 * The reads of the model classes, as WE calls them: `findAll`, `findOne`, `count` and `query` on the
 * stand-ins of `@we/entities`, with the query shapes of the app shell. The backend ports are installed
 * as a host installs them, and the perspective answers SPARQL only: it has no model query.
 */
import { FlowTransitionProposal } from '@coasys/ad4m';
import {
  AgentSettings,
  CollectionBlock,
  type EntityWrite,
  getEntity,
  registerEntityWriteCheck,
  Signal,
  SignalType,
  Template,
} from '@we/entities';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { createAd4mBackendPorts } from '../src/backendPortsAdapter';
import { AGENT, OTHER, predicateOf, space } from './support/sparqlSpace';

beforeAll(() => {
  // The ports listen to the agent status as they are made, and call nothing else.
  createAd4mBackendPorts({ on: () => () => {} } as never, { selfId: () => AGENT } as never);
});

type Row = Record<string, unknown>;

/** The stand-ins, typed loosely: the test passes queries as a caller with no types passes them. */
interface Reads {
  findAll(dataset: unknown, query?: Row): Promise<Row[]>;
  findOne(dataset: unknown, query?: Row): Promise<Row | null>;
  count(dataset: unknown, query?: Row): Promise<number>;
  findAllAndCount(dataset: unknown, query?: Row): Promise<{ results: Row[]; totalCount: number }>;
  paginate(dataset: unknown, size: number, page: number, query?: Row): Promise<{ results: Row[]; totalCount: number }>;
  query(
    dataset: unknown,
    query?: Row,
  ): {
    first: Promise<{ results: Row[] }>;
    getSnapshot(): { data?: { results: Row[] } };
    subscribe(listener: () => void): () => void;
    dispose(): void;
  };
}

const reads = (standIn: unknown) => standIn as Reads;
const ids = (rows: Row[]) => rows.map((row) => row.id);

function seeded() {
  const made = space();
  made.create('CollectionBlock', 'urn:example:call', { title: 'Call', kind: 'call' });
  made.create('CollectionBlock', 'urn:example:first', { title: 'First' });
  made.create('CollectionBlock', 'urn:example:second', { title: 'Second' }, { author: OTHER });
  for (const child of ['urn:example:first', 'urn:example:second']) {
    made.link('urn:example:call', predicateOf('CollectionBlock', 'children'), `<${child}>`);
  }
  made.create('Signal', 'urn:example:like', { signalTypeId: 'urn:example:type', value: 1 });
  made.link('urn:example:first', predicateOf('CollectionBlock', 'signals'), '<urn:example:like>');
  made.create('Template', 'urn:example:template', { name: 'Page', slug: 'page', description: 'A page' });
  return made;
}

describe('a read on a model class', () => {
  it('answers from SPARQL, oldest first', async () => {
    const own = seeded();
    const rows = await reads(CollectionBlock).findAll(own.perspective);
    expect(ids(rows)).toEqual(['urn:example:call', 'urn:example:first', 'urn:example:second']);
    expect(rows[0]).toBeInstanceOf(getEntity('CollectionBlock'));
    expect(own.queries.length).toBeGreaterThan(0);
  });

  it('reads one record, or null', async () => {
    const own = seeded();
    const found = await reads(Template).findOne(own.perspective, { where: { slug: 'page' } });
    expect(found).toMatchObject({ id: 'urn:example:template', name: 'Page', author: AGENT });
    expect(await reads(Template).findOne(own.perspective, { where: { id: 'urn:example:none' } })).toBeNull();
  });

  it('gives the fields that `properties` names, on the record and on an included one', async () => {
    const own = seeded();
    const [row] = await reads(Template).findAll(own.perspective, { properties: ['name'] });
    expect(row.name).toBe('Page');
    expect(row.description).toBeFalsy();

    const [call] = await reads(CollectionBlock).findAll(own.perspective, {
      where: { id: ['urn:example:call'] },
      include: { children: { polymorphic: true, properties: ['title'] } },
    });
    expect((call.children as Row[]).map((child) => child.title)).toEqual(['First', 'Second']);
  });

  it('narrows to a parent that a relation names, with an order and a projection', async () => {
    const own = seeded();
    const rows = await reads(CollectionBlock).findAll(own.perspective, {
      parent: { id: 'urn:example:call', relation: 'children', entity: 'CollectionBlock' },
      order: { createdAt: 'DESC' },
      include: { $signals: { from: 'signals', count: true } },
    });
    expect(ids(rows)).toEqual(['urn:example:second', 'urn:example:first']);
    expect(rows.map((row) => row.$signals)).toEqual([0, 1]);

    const signals = await reads(Signal).findAll(own.perspective, {
      parent: { id: 'urn:example:first', relation: 'signals' },
    });
    expect(ids(signals)).toEqual(['urn:example:like']);
  });

  it('compares a relation and the author', async () => {
    const own = seeded();
    const holders = await reads(CollectionBlock).findAll(own.perspective, {
      where: { children: 'urn:example:first' },
    });
    expect(ids(holders)).toEqual(['urn:example:call']);
    expect(ids(await reads(CollectionBlock).findAll(own.perspective, { where: { author: OTHER } }))).toEqual([
      'urn:example:second',
    ]);
  });

  it('takes the record author of a `where` that names a property beside it', async () => {
    const own = seeded();
    const mine = await reads(Signal).findAll(own.perspective, {
      where: { signalTypeId: 'urn:example:type', author: AGENT },
    });
    expect(ids(mine)).toEqual(['urn:example:like']);
    expect(await reads(Signal).findAll(own.perspective, { where: { value: 1, author: OTHER } })).toEqual([]);
  });

  it('counts all the matches, whatever page the read asks', async () => {
    const own = seeded();
    expect(await reads(CollectionBlock).count(own.perspective)).toBe(3);
    expect(await reads(SignalType).count(own.perspective)).toBe(0);

    const counted = await reads(CollectionBlock).findAllAndCount(own.perspective, { limit: 1 });
    expect([ids(counted.results), counted.totalCount]).toEqual([['urn:example:call'], 3]);

    const page = await reads(CollectionBlock).paginate(own.perspective, 2, 2);
    expect([ids(page.results), page.totalCount]).toEqual([['urn:example:second'], 3]);
  });

  it('includes each forward relation for `includeAll`', async () => {
    const own = seeded();
    const [call] = await reads(CollectionBlock).findAll(own.perspective, {
      where: { id: 'urn:example:call' },
      includeAll: true,
    });
    expect(ids(call.children as Row[])).toEqual(['urn:example:first', 'urn:example:second']);
  });

  it('reads an instance again with `get`', async () => {
    const own = seeded();
    const found = (await reads(Template).findOne(own.perspective, { where: { slug: 'page' } })) as Row & {
      get(): Promise<unknown>;
    };
    own.write({ op: 'update', entity: 'Template', id: 'urn:example:template', fields: { name: 'Renamed' } });
    await found.get();
    expect(found.name).toBe('Renamed');
  });

  it('keeps a live read up to date, and releases its watches', async () => {
    const own = seeded();
    const opened = reads(Template).query(own.perspective, { properties: ['name'] });
    const stop = opened.subscribe(() => {});
    expect((await opened.first).results.map((row) => row.name)).toEqual(['Page']);
    own.write({ op: 'create', entity: 'Template', id: 'urn:example:next', fields: { name: 'Next' } });
    await vi.waitFor(() => expect(opened.getSnapshot().data!.results.map((row) => row.name)).toEqual(['Page', 'Next']));
    stop();
    opened.dispose();
    expect(own.watching()).toBe(0);
  });

  it('answers the activity read of the app shell, with its derived container', async () => {
    const own = seeded();
    own.create('TextBlock', 'urn:example:reply', { text: 'Yes' });
    own.link('urn:example:first', predicateOf('CollectionBlock', 'thread'), '<urn:example:reply>');
    // The shape of `CONTAINER_ACTIVITY_QUERY`.
    const rows = await reads(CollectionBlock).findAll(own.perspective, {
      properties: ['author', 'createdAt', 'mentions', 'partOf'],
      include: {
        $latestChild: { from: 'children', order: { createdAt: 'DESC' }, limit: 1 },
        $latestReply: { from: 'thread', order: { createdAt: 'DESC' }, limit: 1 },
      },
    });
    const byId = new Map(rows.map((row) => [row.id, row]));
    expect(byId.get('urn:example:first')!.partOf).toBe('urn:example:call');
    expect(byId.get('urn:example:call')!.$latestChild).toMatchObject({ id: 'urn:example:second' });
    expect(byId.get('urn:example:first')!.$latestReply).toMatchObject({ id: 'urn:example:reply' });
  });

  it('answers the read of the records kernel: a container, a field and the newest first', async () => {
    const own = seeded();
    const rows = await reads(CollectionBlock).findAll(own.perspective, {
      parent: { id: 'urn:example:call', relation: 'children', entity: 'CollectionBlock' },
      where: { title: ['First', 'Second'] },
      order: { createdAt: 'desc' },
      limit: 1,
      properties: ['title', 'createdAt'],
    });
    expect(rows.map((row) => row.title)).toEqual(['Second']);
  });

  it('refuses what the reader cannot answer', async () => {
    const own = seeded();
    const model = getEntity('Template') as unknown as Record<string, (...args: unknown[]) => unknown>;
    await expect(reads(Template).findAll(own.perspective, { after: 'cursor' })).rejects.toThrow('a page cursor');
    await expect(reads(Template).findAll(own.perspective, { distinct: true })).rejects.toThrow(
      'the query option distinct',
    );
    expect(() => model.query(own.perspective, { count: true })).toThrow('a live count');
    expect(() => model.query(own.perspective, {}, { className: 'Template' })).toThrow('a read by class name');
    expect(() => model.page(own.perspective)).toThrow('Ad4mModel.page');
    expect(() => model.findAllOf(own.perspective, [])).toThrow('Ad4mModel.findAllOf');
    expect(() => model.queryOf(own.perspective, [])).toThrow('Ad4mModel.queryOf');
  });
});

describe('a `json` property', () => {
  it('reads as its value, and the record reads as unchanged', async () => {
    const own = seeded();
    own.create('AgentSettings', 'urn:example:settings', { datasetOrder: ['b', 'a'] });
    const found = (await reads(AgentSettings).findOne(own.perspective)) as Row & { changedFields(): string[] };
    expect(found.datasetOrder).toEqual(['b', 'a']);
    expect(found.changedFields()).toEqual([]);
  });
});

/**
 * The reads that a write makes first. The check refuses each write, so the test needs no executor:
 * the read must be complete before the check can answer.
 */
describe('the read before a write', () => {
  afterEach(() => registerEntityWriteCheck(null));

  /** Refuse each write, and keep what the check saw. */
  const refusing = () => {
    const seen: (Pick<EntityWrite, 'entity' | 'kind'> & { record: unknown })[] = [];
    registerEntityWriteCheck(async (write) => {
      seen.push({ entity: write.entity, kind: write.kind, record: await write.record?.() });
      throw new Error('refused');
    });
    return seen;
  };

  interface Writes {
    delete(dataset: unknown, id: string): Promise<void>;
    addRelation(dataset: unknown, id: string, relation: string, target: string): Promise<void>;
  }

  it('gives a write check the record of a delete by id', async () => {
    const own = seeded();
    const seen = refusing();
    const model = Template as unknown as Writes;
    await expect(model.delete(own.perspective, 'urn:example:template')).rejects.toThrow('refused');
    expect(seen).toMatchObject([
      { entity: 'Template', kind: 'delete', record: { id: 'urn:example:template', name: 'Page', author: AGENT } },
    ]);
    expect(own.queries.length).toBeGreaterThan(0);
  });

  it('loads the record of a relation write through the stand-in', async () => {
    const own = seeded();
    const seen = refusing();
    const model = CollectionBlock as unknown as Writes;
    await expect(
      model.addRelation(own.perspective, 'urn:example:call', 'children', 'urn:example:like'),
    ).rejects.toThrow('refused');
    expect(seen).toMatchObject([
      { entity: 'CollectionBlock', kind: 'add', record: { id: 'urn:example:call', title: 'Call' } },
    ]);
  });

  it('writes nothing onto a record that is not there, and names a relation it cannot write', async () => {
    const own = seeded();
    const seen = refusing();
    const model = CollectionBlock as unknown as Writes;
    await model.addRelation(own.perspective, 'urn:example:none', 'children', 'urn:example:like');
    await expect(model.addRelation(own.perspective, 'urn:example:call', 'columns', 'urn:example:like')).rejects.toThrow(
      /"columns" cannot be written on CollectionBlock/,
    );
    expect(seen).toEqual([]);
  });
});

describe('a class that the SDK declares', () => {
  it('keeps the model query', async () => {
    const modelQuery = vi.fn(async () => ({ instances: [], totalCount: 0 }));
    expect(await FlowTransitionProposal.findAll({ modelQuery } as never)).toEqual([]);
    expect(modelQuery).toHaveBeenCalledOnce();
  });
});
