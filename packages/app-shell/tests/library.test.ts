/**
 * The person's library as the assistants reach it, over a real (in-memory) backend: a part kept
 * there is a `Template` the template pickers leave out and the library finds; a kind, flow or the
 * rules of a space are kept as a listing bringing only that, kept once however often it is kept,
 * and read back as what the bundle brings.
 */
import { createInMemoryBackendPorts } from '@we/backend-inmemory';
import { BundleListing, decodeTemplateFile } from '@we/entities';
import type { BundleRecordType, ExampleEntry, TemplateSchema } from '@we/schema-shared';
import { beforeEach, describe, expect, it } from 'vitest';

import { createLibrary, type LibraryDeps } from '../src/shared/library/library';
import { packViews } from '../src/shared/packs/spacePacks';
import { stepNeeds } from '../src/shared/workflowViews';

const book: BundleRecordType = {
  name: 'Book',
  description: 'A book someone suggested',
  manifest: { version: '1', entities: { Book: {} } } as unknown as BundleRecordType['manifest'],
};
const rules = {
  format: 1,
  permissions: [
    { action: '*', by: ['member'] },
    { action: 'Policy.edit', by: [{ role: 'admin' }] },
  ],
};
const flow = {
  name: 'Reading',
  entities: ['Book'],
  states: [{ name: 'Suggested' }, { name: 'Read' }],
  transitions: [{ from: 'Suggested', to: 'Read', name: 'Finish' }],
};

const part: TemplateSchema = {
  type: 'Column',
  schemaVersion: 1,
  meta: { name: 'Book list', role: 'part', sample: { books: [{ title: 'Piranesi' }] }, recordTypes: ['Book'] },
  $queries: { books: { entity: 'Book' } },
  children: [{ type: '$each', props: { items: { $: 'local.books' }, as: 'b' }, children: [] }],
} as unknown as TemplateSchema;

describe('the library', () => {
  let library: unknown;
  let marketplace: unknown;
  let changed = 0;
  let added: { from: string; types: readonly BundleRecordType[] }[];

  function make(overrides: Partial<LibraryDeps> = {}) {
    return createLibrary({
      library: () => library,
      marketplace: () => marketplace,
      here: () => library,
      space: () => ({
        name: 'Book club',
        recordTypes: [book],
        workflows: [flow as never],
        policy: rules as never,
      }),
      addRecordTypes: (from, types) => (added.push({ from, types }), Promise.resolve([])),
      keepTheme: () => Promise.resolve('theme-1'),
      changed: () => void changed++,
      now: () => 1_700_000_000_000,
      ...overrides,
    });
  }

  beforeEach(async () => {
    const ports = createInMemoryBackendPorts(
      { selfId: () => 'did:key:z6Mk' },
      {
        agent: { id: 'did:key:z6Mk', unlocked: true },
        datasets: [
          { id: 'root', name: 'Mine' },
          { id: 'market', name: 'Marketplace' },
        ],
      },
    );
    library = (await ports.lifecycle.get('root'))!.handle;
    marketplace = (await ports.lifecycle.get('market'))!.handle;
    changed = 0;
    added = [];
  });

  it('keeps a part as a template with the role of one, and finds it as a part, read back whole', async () => {
    const lib = make();
    const id = await lib.keepPart(part);
    expect(changed).toBe(1);
    const found = await lib.find(['mine', 'marketplace']);
    expect(found).toEqual([{ id, name: 'Book list', description: '', kind: 'part', source: 'mine' }]);
    const read = await lib.readPart(id, 'mine');
    expect(read?.meta?.sample).toEqual({ books: [{ title: 'Piranesi' }] });
    expect(await lib.readPart(id, 'marketplace')).toBeUndefined();
  });

  it('keeps a record type as a listing bringing only it, once however often it is kept', async () => {
    const lib = make();
    expect(await lib.keep('recordType', 'book')).toBe('Kept the record type Book in their library.');
    await lib.keep('recordType', 'Book');
    const listings = (await BundleListing.findAll(library as never)) as unknown as Record<string, unknown>[];
    expect(listings).toHaveLength(1);
    expect(listings[0]!.kind).toBe('recordType');
    expect(await lib.find(['mine'])).toEqual([
      expect.objectContaining({ name: 'Book', kind: 'recordType', source: 'mine' }),
    ]);
  });

  it('keeps a flow with the record types it moves, and reads both back', async () => {
    const lib = make();
    expect(await lib.keep('flow', 'reading')).toContain('with the record types it moves (Book)');
    const [listing] = await lib.find(['mine']);
    const kept = await lib.readKept(listing!.id, 'mine');
    expect(kept?.workflows).toEqual([flow]);
    expect(kept?.recordTypes.map((t) => t.name)).toEqual(['Book']);
  });

  it('keeps the rules, and says what a space lacks rather than keeping nothing quietly', async () => {
    const lib = make();
    expect(await lib.keep('rules', undefined)).toBe('Kept the rules of Book club in their library.');
    const [listing] = await lib.find(['mine']);
    expect((await lib.readKept(listing!.id, 'mine'))?.policy).toEqual(rules);
    await expect(lib.keep('flow', 'Chores')).rejects.toThrow('This space has no flow "Chores". Its flows: Reading.');
  });

  it('puts a kept record type into the space by name, and says when none is kept by it', async () => {
    const lib = make();
    await lib.keep('recordType', 'Book');
    expect(await lib.installRecordType('Book')).toBe(true);
    expect(added[0]!.types.map((t) => t.name)).toEqual(['Book']);
    expect(await lib.installRecordType('Shelf')).toBe(false);
  });

  it('reads example rows from the space, leaving out a filter bound to the page', async () => {
    const lib = make();
    // A part is a template record too: rows of it are what there is to read here.
    await lib.keepPart(part);
    const rows = await lib.sample({ entity: 'Template', where: { name: { $: 'local.search' } } }, 6);
    expect(rows).toHaveLength(1);
    expect(decodeTemplateFile<TemplateSchema>(rows[0]!.schema)?.meta?.name).toBe('Book list');
    expect(await lib.sample({ entity: 'Template', where: { name: 'Nothing' } }, 6)).toEqual([]);
  });

  it('lists the pieces of the examples and reads a part and a kind back from one', async () => {
    const example = {
      format: 'we-example',
      id: 'journal',
      name: 'Journal',
      description: '',
      icon: 'book-open',
      labels: { archetype: ['journal'], community: [], mood: [], density: 'airy' },
      contents: { views: ['Issue'], themes: ['Paper'], parts: ['Book list'], recordTypes: ['Book'] },
      note: '',
      parts: [{ ...part, id: 'book-list' }],
      bundle: {
        id: 'journal',
        templates: [{ id: 'issue', meta: { name: 'Issue', role: 'view' } }],
        themes: [{ id: 'paper', name: 'Paper', overrides: {} }],
        recordTypes: [book],
      },
      sample: { route: '/', agents: [], records: [] },
    } as unknown as ExampleEntry;
    const lib = make({
      examples: { summaries: () => [example], load: () => Promise.resolve([example]) },
    });
    expect((await lib.find(['examples'])).map((b) => `${b.kind} ${b.id}`)).toEqual([
      'view journal/issue',
      'part journal/book-list',
      'theme journal/theme:paper',
      'recordType journal/recordType:Book',
    ]);
    expect((await lib.readPart('journal/book-list', 'examples'))?.meta?.name).toBe('Book list');
    expect(await lib.readKept('journal/recordType:Book', 'examples')).toMatchObject({
      id: 'journal',
      recordTypes: [book],
    });
    expect(await lib.readKept('journal/book-list', 'examples')).toBeUndefined();
    // Not a dataset: nothing of the examples is looked for in one.
    expect(await lib.find(['mine'])).toEqual([]);
    // A part's kinds come from the example it is in, before anybody's library is asked.
    expect(await lib.installRecordType('Book', 'journal/book-list')).toBe(true);
    expect(added).toEqual([{ from: 'journal', types: [book] }]);
    expect(await lib.installRecordType('Kiln', 'journal/book-list')).toBe(false);
  });

  it('brings the kinds of involvement an example’s part names, and no others', async () => {
    const word = (slug: string) => ({ entity: 'InvolvementType', fields: { slug, name: slug } });
    const list = { ...part, id: 'rota', $queries: { people: { entity: 'Involvement' } } };
    const example = {
      id: 'hall',
      parts: [{ ...list, children: [{ $: "filter(local.people, { kind: 'on-it' })" }] }],
      bundle: { id: 'hall', starters: [{ id: 's', records: [word('on-it'), word('going')] }] },
    } as unknown as ExampleEntry;
    const asked: unknown[] = [];
    const lib = make({
      examples: { summaries: () => [], load: () => Promise.resolve([example]) },
      addMissing: (starter) => (asked.push(...(starter.records ?? [])), Promise.resolve(starter.records ?? [])),
    });
    expect(await lib.bringWords!('hall/rota')).toEqual(['on-it']);
    expect(asked).toHaveLength(1);
  });

  it('offers the community packs beside the features’ parts, saying what each does', async () => {
    const lib = make({ packs: { list: () => packViews(stepNeeds), add: () => Promise.resolve([]) } });
    const consent = (await lib.find(['features'])).find((block) => block.id === 'pack:consent');
    expect(consent).toMatchObject({ kind: 'pack', name: 'Consent' });
    expect(consent?.description).toContain('Steps: Proposed, then Agreed (3 approvals and no objections).');
  });
});
