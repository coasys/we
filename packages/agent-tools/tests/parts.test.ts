/**
 * Parts: lifting a node out of a template with what it reads from the root, keeping it with example
 * rows of only the fields it reads, and putting it into another template through the ordinary patch
 * path — and the library tools both assistants use for it.
 */
import { encodeTemplateFile } from '@we/entities';
import { ensureNodeIds, type SchemaNode, type TemplateSchema } from '@we/schema-shared';
import { describe, expect, it, vi } from 'vitest';

import type { RecordInput } from '../src/core/toolset';
import { prepareForModel } from '../src/records/template/nodeAliases';
import {
  insertablePart,
  liftPart,
  onlySamples,
  partTemplate,
  partWithSamples,
  sampleRows,
} from '../src/records/template/parts';
import { patchTemplate } from '../src/records/template/templateToolset';
import {
  createLibraryToolset,
  FIND_BUILDING_BLOCKS,
  FIND_EXAMPLES,
  KEEP_PART,
  type LibraryHost,
  OPEN_IN_LIBRARY,
  READ_EXAMPLE,
  USE_KEPT,
  USE_PART,
} from '../src/session/library';

const card = (as: string) => ({
  type: 'Row',
  id: 'card',
  props: { p: '400' },
  children: [
    { type: 'we-text', id: 'title', children: [{ $: `${as}.title` }] },
    { type: 'we-text', id: 'by', children: [{ $: `${as}.writer + ' · ' + ${as}.pickedBy` }] },
    {
      type: 'we-button',
      id: 'next',
      props: { onClick: { $invoke: 'record.update', args: ['Book', { $: `${as}.id` }, { status: 'Next' }] } },
      children: ['Next'],
    },
  ],
});

const bookClub = {
  type: 'Column',
  id: 'root',
  schemaVersion: 1,
  meta: { name: 'Book club', description: '', icon: 'book' },
  $queries: {
    ideas: { entity: 'Book', where: { status: 'Suggested' } },
    unrelated: { entity: 'Meeting' },
  },
  $localState: { open: { type: 'boolean', initial: false }, keep: { type: 'number', initial: 1, persist: 'keep' } },
  children: [
    { type: 'we-text', id: 'heading', children: ['Ideas'] },
    {
      type: 'Column',
      id: 'list',
      props: { gap: '300' },
      children: [
        { type: 'we-text', id: 'count', children: [{ $: "count(local.ideas) + ' ideas'" }] },
        { type: '$each', id: 'each', props: { items: { $: 'local.ideas' }, as: 'book' }, children: [card('book')] },
        { type: 'we-button', id: 'toggle', props: { onClick: { $toggleLocal: 'open' } }, children: ['More'] },
      ],
    },
  ],
} as unknown as TemplateSchema;

describe('lifting a part', () => {
  it('takes the root queries and local state it reads, and only those', () => {
    const lifted = liftPart(bookClub, 'list');
    if ('error' in lifted) throw new Error(lifted.error);
    const node = lifted.node as SchemaNode & { $queries: object; $localState: object };
    expect(Object.keys(node.$queries)).toEqual(['ideas']);
    expect(node.$localState).toEqual({ open: { type: 'boolean', initial: false } });
    expect(lifted.recordTypes).toEqual(['Book']);
    expect(lifted.fields).toEqual({ ideas: ['title', 'writer', 'pickedBy'] });
  });

  it('refuses a node that reads the row of a list around it, and says to keep the list', () => {
    const lifted = liftPart(bookClub, 'card');
    expect(lifted).toEqual({ error: expect.stringContaining('reads "book" from a list around it') });
  });

  it('refuses the whole layout and a node it does not have', () => {
    expect(liftPart(bookClub, 'root')).toMatchObject({ error: expect.stringContaining('whole layout') });
    expect(liftPart(bookClub, 'nope')).toMatchObject({ error: expect.stringContaining('no node nope') });
  });

  it('keeps of each example row only the fields the part reads', () => {
    const rows = [{ id: 'b1', title: 'Piranesi', writer: 'Clarke', pickedBy: 'Ana', notes: 'private' }];
    expect(sampleRows(rows, ['title', 'writer', 'pickedBy'])).toEqual([
      { title: 'Piranesi', writer: 'Clarke', pickedBy: 'Ana' },
    ]);
  });

  it('draws against its examples where it is not in a space', () => {
    const lifted = liftPart(bookClub, 'list');
    if ('error' in lifted) throw new Error(lifted.error);
    const part = partTemplate(lifted, { name: 'Ideas' }, { ideas: [{ title: 'Kindred' }] });
    const drawn = partWithSamples(part) as SchemaNode & { $queries: object; $localState: Record<string, unknown> };
    expect(drawn.$queries).toEqual({});
    expect(drawn.$localState.ideas).toEqual({ type: 'array', initial: [{ title: 'Kindred' }] });
    // Read as a query's is: an empty state that waits for `ideasLoaded` shows the examples.
    expect(drawn.$localState.ideasLoaded).toEqual({ type: 'boolean', initial: true });
    expect(drawn.$localState.ideasStatus).toEqual({ type: 'object', initial: { state: 'ready' } });
  });

  it('asks a space for nothing when drawn from its samples alone, at any depth, and leaves the part as it was', () => {
    const part = Object.freeze({
      type: 'Column',
      children: [{ type: 'Row', $queries: { votes: { entity: 'Vote' } }, $localState: { open: { type: 'boolean' } } }],
    }) as unknown as SchemaNode;
    // A part read from a store is a proxy, which a structured clone refuses.
    const drawn = onlySamples(new Proxy(part, {}));
    expect(drawn.children).toEqual([
      {
        type: 'Row',
        $localState: {
          open: { type: 'boolean' },
          votes: { type: 'array', initial: [] },
          votesLoaded: { type: 'boolean', initial: true },
          votesStatus: { type: 'object', initial: { state: 'ready' } },
        },
      },
    ]);
    expect(JSON.stringify(part)).toContain('$queries');
  });

  it('goes into another template through the ordinary patch path, and draws its own data there', () => {
    const lifted = liftPart(bookClub, 'list');
    if ('error' in lifted) throw new Error(lifted.error);
    const node = insertablePart(partTemplate(lifted, { name: 'Ideas' }));
    expect(JSON.stringify(node)).not.toContain('"id"');
    const other = ensureNodeIds({
      type: 'Column',
      schemaVersion: 1,
      meta: { name: 'Other', description: '', icon: 'cube' },
      children: [{ type: 'we-text', children: ['Hello'] }],
    } as unknown as TemplateSchema) as TemplateSchema;
    const record: RecordInput = {
      id: 't',
      className: 'Template',
      properties: { version: 1, schema: `data:application/json;base64,${encodeTemplateFile(other).data_base64}` },
    };
    const patched = patchTemplate(
      record,
      1,
      [{ targetId: 'n1', insert: { children: { node } } }],
      [{ name: 'Book', properties: {} } as never],
    );
    if ('error' in patched) throw new Error(patched.error);
    const inserted = (patched.schema.children as SchemaNode[]).at(-1) as SchemaNode & { $queries: object };
    expect(Object.keys(inserted.$queries)).toEqual(['ideas']);
  });
});

function library(overrides: Partial<LibraryHost> = {}) {
  const kept: TemplateSchema[] = [];
  const host: LibraryHost = {
    tree: () => Promise.resolve(prepareForModel(bookClub).schema),
    recordTypes: () => ['Book'],
    sample: () => Promise.resolve([{ id: 'b1', title: 'Piranesi', writer: 'Clarke', pickedBy: 'Ana', secret: 'x' }]),
    keepPart: (part) => (kept.push(part), Promise.resolve('part-1')),
    find: () =>
      Promise.resolve([
        { id: 'm1', name: 'Book list', description: 'Books in rows', kind: 'part', source: 'marketplace' },
        { id: 'p1', name: 'Post card', description: 'A post, with its author', kind: 'part', source: 'mine' },
        { id: 't1', name: 'Forest', description: 'Greens', kind: 'theme', source: 'mine' },
      ]),
    readPart: () => Promise.resolve(undefined),
    ...overrides,
  };
  return { tools: createLibraryToolset(host), kept, host };
}

describe('the library tools', () => {
  it('open the library at what was found, only where the host can', async () => {
    expect(library().tools.tools.some((t) => t.name === OPEN_IN_LIBRARY)).toBe(false);
    const opened: unknown[] = [];
    const { tools } = library({ open: (block) => (opened.push(block), 'Opened Forest in the library.') });
    const answer = await tools.call(OPEN_IN_LIBRARY, { id: 't1', kind: 'theme', source: 'mine' });
    expect(answer.text).toBe('Opened Forest in the library.');
    expect(opened).toEqual([{ id: 't1', kind: 'theme', source: 'mine' }]);
    expect((await tools.call(OPEN_IN_LIBRARY, { id: 't1', kind: 'poster', source: 'mine' })).text).toMatch(/^Error/);
  });

  it('keep a part with example rows of what it reads, and ask first', async () => {
    const { tools, kept } = library();
    const keep = tools.tools.find((t) => t.name === KEEP_PART)!;
    expect(keep.confirm?.({ name: 'Ideas' })).toContain('with up to six of the rows it shows here as examples');
    // The aliases the model reads: n1 the root, n2 the heading, n3 the list.
    const answer = await tools.call(KEEP_PART, { node: 'n3', name: 'Ideas' });
    expect(answer.text).toContain('Kept "Ideas" in their library as part-1, with 1 example row');
    expect(kept[0]!.meta.sample).toEqual({ ideas: [{ title: 'Piranesi', writer: 'Clarke', pickedBy: 'Ana' }] });
    expect(kept[0]!.meta.role).toBe('part');
  });

  it('keep a part without examples when asked', async () => {
    const { tools, kept } = library();
    await tools.call(KEEP_PART, { node: 'n3', name: 'Ideas', samples: false });
    expect(kept[0]!.meta.sample).toBeUndefined();
  });

  it('find theirs first, by kind and words', async () => {
    const { tools } = library();
    const answer = await tools.call(FIND_BUILDING_BLOCKS, { kind: 'part' });
    expect(answer.text.split('\n')[0]).toContain('p1 (part, theirs)');
    expect((await tools.call(FIND_BUILDING_BLOCKS, { about: 'author' })).text).toBe(
      '- p1 (part, theirs): Post card — A post, with its author',
    );
  });

  it('say which record types a part would add to the space', async () => {
    const { tools } = library({
      find: () =>
        Promise.resolve([
          {
            id: 'e/vote',
            name: 'Vote',
            description: 'Ideas.',
            kind: 'part',
            source: 'examples',
            recordTypes: ['Book', 'Idea'],
          },
        ]),
    });
    expect((await tools.call(FIND_BUILDING_BLOCKS, {})).text).toBe(
      '- e/vote (part, examples): Vote — Ideas. Adds to the space: Idea.',
    );
  });

  it('hand over a part to insert, putting in a record type the library keeps', async () => {
    const lifted = liftPart(bookClub, 'list');
    if ('error' in lifted) throw new Error(lifted.error);
    const installRecordType = vi.fn(() => Promise.resolve(true));
    const { tools } = library({
      recordTypes: () => [],
      readPart: () => Promise.resolve(partTemplate(lifted, { name: 'Ideas' })),
      installRecordType,
    });
    const answer = await tools.call(USE_PART, { id: 'p1', source: 'mine' });
    expect(installRecordType).toHaveBeenCalledWith('Book', undefined);
    expect(answer.text).toContain('Book was put in');
    // What to make for it to draw anything.
    expect(answer.text).toMatch(/is empty until there are some: \w+ = Book/);
    expect(answer.text).toContain('"$queries"');
  });

  it('say which kinds a part needs that nobody keeps', async () => {
    const lifted = liftPart(bookClub, 'list');
    if ('error' in lifted) throw new Error(lifted.error);
    const { tools } = library({
      recordTypes: () => [],
      readPart: () => Promise.resolve(partTemplate(lifted, { name: 'Ideas' })),
    });
    expect((await tools.call(USE_PART, { id: 'p1', source: 'mine' })).text).toContain(
      'It reads Book, which this space does not have',
    );
  });
});

describe('the examples', () => {
  const summary = {
    id: 'field-notes',
    name: 'Field Notes',
    description: 'A journal of essays and figures',
    icon: 'book-open',
    labels: { archetype: ['journal'], community: ['writers'], mood: ['quiet', 'archival'], density: 'airy' as const },
    contents: { views: ['Issue'], themes: ['Paper'], parts: ['Essay card'], recordTypes: ['Essay'] },
  };
  const entry = {
    ...summary,
    format: 'we-example' as const,
    note: 'Wide margins, one essay at a time.',
    parts: [{ id: 'essay-card', meta: { name: 'Essay card', role: 'part' }, type: 'we-box' }],
    bundle: {
      id: 'field-notes',
      templates: [{ id: 'issue', meta: { name: 'Issue', role: 'view' } }],
      themes: [
        {
          id: 'paper',
          name: 'Paper',
          overrides: {
            polarity: 'light',
            accentHue: 28,
            headingFontFamily: "'Young Serif', Georgia, serif",
            fontFaces: [{ family: 'Young Serif', src: `data:font/woff2;base64,${'A'.repeat(90_000)}` }],
          },
        },
      ],
      recordTypes: [{ name: 'Essay' }],
    },
    sample: { route: '/', agents: [], records: [] },
  };
  const examples = () =>
    library({
      examples: () => Promise.resolve([summary]),
      readExample: (id) => Promise.resolve(id === 'field-notes' ? (entry as never) : undefined),
    });

  it('are offered only where the host has them', () => {
    expect(library().tools.tools.map((t) => t.name)).not.toContain(FIND_EXAMPLES);
    expect(examples().tools.tools.map((t) => t.name)).toEqual(expect.arrayContaining([FIND_EXAMPLES, READ_EXAMPLE]));
  });

  it('are found by what they are and how they feel', async () => {
    const { tools } = examples();
    expect((await tools.call(FIND_EXAMPLES, { archetype: 'journal', mood: 'quiet' })).text).toContain(
      '- field-notes: Field Notes',
    );
    expect((await tools.call(FIND_EXAMPLES, { density: 'dense' })).text).toBe('No example matches that.');
    expect((await tools.call(FIND_EXAMPLES, { about: 'archival essays' })).text).toContain('views: Issue');
    // By what is inside it, where nothing about the whole says so.
    expect((await tools.call(FIND_EXAMPLES, { about: 'cards' })).text).toContain('- field-notes');
  });

  it('read back with their note, and their pieces named as use_part and use_kept take them', async () => {
    const { text } = await examples().tools.call(READ_EXAMPLE, { id: 'field-notes' });
    expect(text).toContain('Wide margins, one essay at a time.');
    expect(text).toContain('Essay card (field-notes/essay-card)');
    expect(text).toContain('Essay (field-notes/recordType:Essay)');
    expect(text).toContain(
      'Theme Paper (field-notes/theme:paper; light, rust accent, serif headings in Young Serif): {"polarity":"light"',
    );
    // Its font is said to be there, and not spelled out: it was nine tenths of the answer.
    expect(text).toContain('a file, kept as it is: font/woff2, 88 KB');
    expect(text.length).toBeLessThan(2000);
  });

  it('are a place find_building_blocks looks, after the person’s own and the marketplace', async () => {
    const { tools } = library({
      find: (from) =>
        Promise.resolve(
          [
            {
              id: 'field-notes/essay-card',
              name: 'Essay card',
              description: '',
              kind: 'part' as const,
              source: 'examples' as const,
            },
            { id: 'p1', name: 'Post card', description: '', kind: 'part' as const, source: 'mine' as const },
          ].filter((b) => from.includes(b.source)),
        ),
    });
    expect((await tools.call(FIND_BUILDING_BLOCKS, { kind: 'part' })).text.split('\n')).toEqual([
      '- p1 (part, theirs): Post card',
      '- field-notes/essay-card (part, examples): Essay card',
    ]);
    expect((await tools.call(FIND_BUILDING_BLOCKS, { from: 'examples' })).text).not.toContain('p1');
  });
});

describe('using a kind, flow or rules they kept', () => {
  const flow = { name: 'Reading', entities: ['Book'], states: [] };
  const kept = {
    id: 'flow-reading',
    name: 'Reading',
    recordTypes: [{ name: 'Book' }, { name: 'Shelf' }],
    workflows: [flow],
  };

  it('is offered only where kinds can be put in, and asks first', () => {
    expect(library().tools.tools.some((t) => t.name === USE_KEPT)).toBe(false);
    const { tools } = library({ readKept: () => Promise.resolve(kept), addRecordTypes: () => Promise.resolve([]) });
    expect(tools.tools.find((t) => t.name === USE_KEPT)!.confirm?.({ source: 'mine' })).toContain('from your library');
  });

  it('puts in the kinds it brings that the space lacks, and hands the flow over to save', async () => {
    const addRecordTypes = vi.fn(() => Promise.resolve([] as string[]));
    const { tools } = library({ readKept: () => Promise.resolve(kept), addRecordTypes });
    const answer = await tools.call(USE_KEPT, { id: 'l1', source: 'mine' });
    expect(addRecordTypes).toHaveBeenCalledWith('flow-reading', [{ name: 'Shelf' }]);
    expect(answer.text).toContain('Put the record types Shelf into the space.');
    expect(answer.text).toContain(`flow_save (as new): ${JSON.stringify(flow)}`);
  });

  it('hands rules over to policy_update, after reading the space’s own', async () => {
    const policy = { format: 1, permissions: [] };
    const { tools } = library({
      readKept: () => Promise.resolve({ id: 'rules', name: 'Rules', recordTypes: [], workflows: [], policy }),
      addRecordTypes: () => Promise.resolve([]),
    });
    const answer = await tools.call(USE_KEPT, { id: 'l2', source: 'marketplace' });
    expect(answer.text).toContain("policy_update, after reading the space's with policy_read");
    expect(answer.text).toContain(JSON.stringify(policy));
  });

  it('says what went wrong putting kinds in, and hands nothing over', async () => {
    const { tools } = library({
      readKept: () => Promise.resolve(kept),
      addRecordTypes: () => Promise.resolve(['Shelf clashes']),
    });
    const answer = await tools.call(USE_KEPT, { id: 'l1', source: 'mine' });
    expect(answer.text).toBe('Error: The record types could not be put in: Shelf clashes');
  });
});

describe('the features’ parts', () => {
  const parts = {
    find: () =>
      Promise.resolve([
        { id: 'polls.pollCard', name: 'Poll', description: 'Votes so far', kind: 'part', source: 'features' },
        { id: 'vis.bars', name: 'Bars', description: 'Counts a week', kind: 'part', source: 'features' },
      ] as never),
    featurePart: (id: string) =>
      Promise.resolve(
        id === 'polls.pollCard'
          ? {
              id,
              name: 'Poll',
              feature: 'Polls',
              inputs: [{ name: 'block', description: 'the Poll to show' }],
              schema: null,
            }
          : {
              id,
              name: 'Bars',
              feature: 'Charts',
              inputs: [],
              schema: {
                type: 'VisChart',
                props: { spec: { data: { values: [1, 2, 3, 4, 5].map((n) => ({ week: n })) } } },
              },
            },
      ),
  };

  it('are found by any form of a word, and their names are listed when nothing matches', async () => {
    const { tools } = library(parts);
    expect((await tools.call(FIND_BUILDING_BLOCKS, { about: 'voting' })).text).toContain('polls.pollCard');
    expect((await tools.call(FIND_BUILDING_BLOCKS, { about: 'kiln' })).text).toContain('Bars (vis.bars)');
  });

  it('are placed by name with their inputs, or copied with two sample rows to bind', async () => {
    const { tools } = library(parts);
    const poll = (await tools.call(USE_PART, { id: 'polls.pollCard', source: 'features' })).text;
    expect(poll).toContain('{"type":"$part","props":{"id":"polls.pollCard","inputs":{"block":"…"}}}');
    const bars = (await tools.call(USE_PART, { id: 'vis.bars', source: 'features' })).text;
    expect(bars).toContain('"values":[{"week":1},{"week":2}]');
  });
});

describe('a community pack', () => {
  const consent = {
    id: 'pack:consent',
    name: 'Consent',
    description: 'Agreed when nobody objects.',
    kind: 'pack',
    source: 'features',
  };
  const packs = (problems: string[] = []) => {
    const addPack = vi.fn(() => Promise.resolve(problems));
    const reading = { readKept: () => Promise.resolve(undefined), addRecordTypes: () => Promise.resolve([]) };
    return { addPack, ...library({ find: () => Promise.resolve([consent] as never), addPack, ...reading }) };
  };

  it('is found, and added whole', async () => {
    const { tools, addPack } = packs();
    expect((await tools.call(FIND_BUILDING_BLOCKS, { kind: 'pack', about: 'objects' })).text).toContain('pack:consent');
    expect((await tools.call(USE_KEPT, { id: 'pack:consent', source: 'features' })).text).toMatch(/^Added "Consent"/);
    expect(addPack).toHaveBeenCalledWith('pack:consent');
  });

  it('says why one was not added', async () => {
    const { tools } = packs(['You may not add to this space']);
    const answer = await tools.call(USE_KEPT, { id: 'pack:consent', source: 'features' });
    expect(answer.text).toBe('Error: "Consent" was not added: You may not add to this space');
  });
});
