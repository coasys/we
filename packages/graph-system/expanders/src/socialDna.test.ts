/**
 * The Social DNA seed: given a space's flows, models and templates, which nodes and which lines.
 */
import type { EntityShape, ExpanderContext, GraphNode } from '@we/graph-protocol';
import { clusterAddress } from '@we/graph-protocol';
import { describe, expect, it } from 'vitest';

import {
  DNA_ADD_TYPE,
  DNA_FLOW_TYPE,
  DNA_MODEL_TYPE,
  DNA_TEMPLATE_TYPE,
  type SocialDnaRow,
  socialDnaSeed,
  type SocialDnaSeedOptions,
} from './socialDna';

const shape = (name: string, properties: string[], relations: EntityShape['relations'] = []): EntityShape => ({
  name,
  properties: properties.map((property) => ({ name: property, type: 'string' })),
  relations,
});

const SHAPES: EntityShape[] = [
  shape('WeNode', ['createdAt'], [{ name: 'comments', target: 'CollectionBlock', cardinality: 'many' }]),
  shape('Person', ['name']),
  shape(
    'Task',
    ['title', 'status', 'createdAt'],
    [
      { name: 'assignee', target: 'Person', cardinality: 'one' },
      { name: 'reviewers', target: 'Person', cardinality: 'many' },
      { name: 'blocks', target: 'Task', cardinality: 'many' },
      { name: 'about', target: '', cardinality: 'one' },
      { name: 'comments', target: 'CollectionBlock', cardinality: 'many' },
    ],
  ),
  shape('Note', ['body'], [{ name: 'task', target: 'Task', cardinality: 'one', reverse: true }]),
];

const warnings: string[] = [];
const context: ExpanderContext = {
  query: async () => {
    throw new Error('the seed reads no records');
  },
  defaultDataset: () => 'space',
  models: () => SHAPES,
  warn: (message) => warnings.push(message),
};

const OPTIONS: SocialDnaSeedOptions = {
  flows: [
    {
      name: 'board',
      label: 'Board',
      entities: ['Task'],
      field: 'status',
      steps: [
        { name: 'todo', label: 'To do' },
        { name: 'doing', label: 'Doing' },
        { name: 'dropped', label: 'Dropped' },
        { name: 'done', label: 'Done', final: true },
      ],
      moves: [
        { from: 'todo', to: 'doing' },
        { from: 'todo', to: 'dropped' },
      ],
    },
    { name: 'review', entities: ['Note'], steps: [], moves: [] },
  ],
  models: [{ name: 'Task', label: 'Task', icon: 'check' }, { name: 'Person' }],
  templates: [
    { id: 'cards', name: 'Cards', renders: ['Task', 'Nothing'] },
    { id: 'plain', name: 'Plain', icon: '' },
  ],
};

const seed = (options: SocialDnaSeedOptions) => socialDnaSeed().seed(options, context);
const find = (nodes: GraphNode[], type: string, name: string) =>
  nodes.find((node) => node.id === clusterAddress(type, name))!;
const rows = (node: GraphNode) => JSON.parse(String(node.data?.rows ?? '[]')) as SocialDnaRow[];
const model = (name: string) => clusterAddress(DNA_MODEL_TYPE, name);

describe('the social-dna seed', () => {
  it('draws each flow, model and template in its band, with the box it needs', async () => {
    const { nodes } = await seed(OPTIONS);
    expect(nodes.map((n) => [n.data?.band, n.type, n.label])).toEqual([
      ['flows', DNA_FLOW_TYPE, 'Board'],
      ['flows', DNA_FLOW_TYPE, 'review'],
      ['models', DNA_MODEL_TYPE, 'Task'],
      ['models', DNA_MODEL_TYPE, 'Person'],
      // Not listed, but a flow names it and the space has it: a reference.
      ['models', DNA_MODEL_TYPE, 'Note'],
      ['templates', DNA_TEMPLATE_TYPE, 'Cards'],
      ['templates', DNA_TEMPLATE_TYPE, 'Plain'],
    ]);
    for (const node of nodes) {
      expect(Number(node.data?.width)).toBeGreaterThan(0);
      expect(Number(node.data?.height)).toBeGreaterThan(0);
    }
    expect(find(nodes, DNA_TEMPLATE_TYPE, 'cards').data?.note).toBe('renders Task');
    // A template that declares nothing says nothing.
    expect(find(nodes, DNA_TEMPLATE_TYPE, 'plain').data).not.toHaveProperty('note');
    expect(find(nodes, DNA_TEMPLATE_TYPE, 'plain').data?.icon).toBe('layout');
    expect(warnings).toContain('no model named "Nothing" in this space');
  });

  it('draws a model that is only linked to as a name, and one nothing links to not at all', async () => {
    const { nodes, edges } = await seed({
      models: [{ name: 'Task' }],
      known: [{ name: 'Person', label: 'Somebody', icon: 'user' }],
    });
    // `Note` is in the space but nothing listed refers to it.
    expect(nodes.map((n) => n.label)).toEqual(['Task', 'Somebody']);
    expect(find(nodes, DNA_MODEL_TYPE, 'Person').data).toMatchObject({ builtIn: true, note: 'built-in', icon: 'user' });
    expect(find(nodes, DNA_MODEL_TYPE, 'Person').data).not.toHaveProperty('rows');
    expect(find(nodes, DNA_MODEL_TYPE, 'Task').data).not.toHaveProperty('builtIn');
    expect(edges.map((e) => [e.source, e.target])).toEqual([[model('Task'), model('Person')]]);
    // The space's own model says it is a record type, with the cube a display falls back to as well.
    expect(find(nodes, DNA_MODEL_TYPE, 'Task').data).toMatchObject({ note: 'record type', icon: 'cube' });
  });

  it("says what a model is in the app's own word, where it has one", async () => {
    const { nodes } = await seed({ models: [{ name: 'Task' }], modelNote: 'shape type' });
    expect(find(nodes, DNA_MODEL_TYPE, 'Task').data?.note).toBe('shape type');
  });

  it('lists eight fields of a long model, the related and flow-written ones among them, and counts the rest', async () => {
    const long = shape(
      'Long',
      ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'status'],
      [{ name: 'owner', target: 'Person', cardinality: 'one' }],
    );
    const { nodes } = await socialDnaSeed().seed(
      {
        models: [{ name: 'Long' }],
        flows: [{ name: 'f', entities: ['Long'], field: 'status' }],
      },
      { ...context, models: () => [...SHAPES, long] },
    );
    const card = find(nodes, DNA_MODEL_TYPE, 'Long');
    expect(rows(card).map((row) => ('field' in row ? row.field : row))).toEqual([
      'a',
      'b',
      'c',
      'd',
      'e',
      'f',
      'status',
      'owner',
      { more: 2 },
    ]);
    expect(Number(card.data?.height)).toBe(68 + 9 * 26 + 12);
  });

  it("widens a flow's card to its pills, and counts the lines past the widest", async () => {
    const flow = async (labels: string[]) => {
      const { nodes } = await seed({
        flows: [{ name: 'f', steps: labels.map((label) => ({ name: label, label })) }],
      });
      return find(nodes, DNA_FLOW_TYPE, 'f').data!;
    };
    expect(await flow(['Open'])).toMatchObject({ width: 240, height: 68 + 34 + 12 });
    const four = await flow(['Proposed', 'Talking', 'Settled', 'Parked']);
    expect(Number(four.width)).toBeGreaterThan(240);
    expect(four.height).toBe(68 + 34 + 12);
    expect(await flow(Array.from({ length: 14 }, (_, i) => `Step ${i}`))).toMatchObject({
      width: 480,
      height: 68 + 3 * 34 + 12,
    });
  });

  it("says a flow's steps, with an arrow only where a move leads to the next", async () => {
    const { nodes } = await seed(OPTIONS);
    const flow = find(nodes, DNA_FLOW_TYPE, 'board');
    expect(flow.data?.note).toBe('4 steps');
    expect(rows(flow)).toEqual([
      {
        steps: [
          { label: 'To do', next: true },
          { label: 'Doing' },
          { label: 'Dropped' },
          { label: 'Done', final: true },
        ],
      },
    ]);
  });

  it("says each field of a model: the one a flow writes, a relation and a collection, not the base's", async () => {
    const { nodes } = await seed(OPTIONS);
    expect(rows(find(nodes, DNA_MODEL_TYPE, 'Task'))).toEqual([
      { field: 'title' },
      { field: 'status', badge: 'flow', driven: true },
      { field: 'assignee', badge: '→ Person' },
      { field: 'reviewers', badge: '[Person]' },
      { field: 'blocks', badge: '[Task]' },
      { field: 'about', badge: '→ anything' },
    ]);
    // A reverse relation is the other model's line.
    const listed = await seed({ models: [{ name: 'Note' }] });
    expect(rows(find(listed.nodes, DNA_MODEL_TYPE, 'Note'))).toEqual([{ field: 'body' }]);
    expect(listed.edges).toEqual([]);
  });

  it('draws a line only for what the data says: changes, applies, refers and renders', async () => {
    const { edges } = await seed(OPTIONS);
    expect(edges.map(({ source, type, target, label }) => ({ source, type, target, label }))).toEqual([
      { source: clusterAddress(DNA_FLOW_TYPE, 'board'), type: 'changes', target: model('Task'), label: 'Task.status' },
      { source: clusterAddress(DNA_FLOW_TYPE, 'review'), type: 'applies', target: model('Note'), label: undefined },
      // One line a pair, named by every field; none from a model to itself or to a base relation.
      { source: model('Task'), type: 'refers', target: model('Person'), label: 'assignee, reviewers' },
      { source: clusterAddress(DNA_TEMPLATE_TYPE, 'cards'), type: 'renders', target: model('Task'), label: undefined },
    ]);
  });

  it('draws a model only something names, by what it is known as', async () => {
    const { nodes } = await seed({
      templates: [{ id: 't', name: 'T', renders: ['Person'] }],
      known: [{ name: 'Person', label: 'Somebody', icon: 'user' }],
    });
    expect(find(nodes, DNA_MODEL_TYPE, 'Person')).toMatchObject({ label: 'Somebody', data: { icon: 'user' } });
  });

  describe('with several bundles', () => {
    const board = { name: 'board', entities: ['Task'], field: 'status', steps: [], moves: [] };
    const link = (edge: { type: string; source: string }, from: string) => edge.source.includes(from);

    it('marks a line across bundles: a flow to a shape of another, a shape to a shape of another', async () => {
      const { edges } = await seed({
        flows: [
          { ...board, bundle: 'Coasys' },
          { name: 'review', entities: ['Note'], bundle: 'Coasys' },
        ],
        models: [
          { name: 'Task', bundle: 'Project management' },
          { name: 'Person', bundle: 'Coasys' },
          { name: 'Note', bundle: 'Coasys' },
        ],
      });
      const across = (e: (typeof edges)[number]) => e.data?.across === true;
      // board (Coasys) changes Task (Project management); Task refers to Person (Coasys).
      expect(edges.filter(across).map((e) => [e.type, e.source, e.target])).toEqual([
        ['changes', clusterAddress(DNA_FLOW_TYPE, 'board'), model('Task')],
        ['refers', model('Task'), model('Person')],
      ]);
      // A flow of Coasys on a shape of Coasys stays inside its bundle.
      const review = edges.find((e) => link(e, 'review'))!;
      expect(review.data).toBeUndefined();
    });

    it('marks nothing where the graph is one bundle, or says no bundle', async () => {
      const { edges } = await seed({ flows: [board], models: [{ name: 'Task' }, { name: 'Person' }] });
      expect(edges.length).toBeGreaterThan(0);
      expect(edges.every((e) => e.data === undefined)).toBe(true);
      // A shape only linked to (no bundle of its own here) is a reference, not a crossing.
      const alone = await seed({ flows: [{ ...board, bundle: 'Coasys' }], models: [] });
      expect(alone.edges.every((e) => e.data === undefined)).toBe(true);
    });

    it('says on a card which bundle it is from', async () => {
      const { nodes } = await seed({
        flows: [{ ...board, bundle: 'Coasys' }],
        models: [{ name: 'Task', bundle: 'Project management' }, { name: 'Person' }],
      });
      expect(find(nodes, DNA_FLOW_TYPE, 'board').data?.note).toBe('0 steps · Coasys');
      expect(find(nodes, DNA_MODEL_TYPE, 'Task').data?.note).toBe('record type · Project management');
      expect(find(nodes, DNA_MODEL_TYPE, 'Person').data?.note).toBe('record type');
    });
  });

  it('ends a band with an add card only where one is asked for', async () => {
    const { nodes } = await seed({ add: { models: 'New model' } });
    expect(nodes).toEqual([
      expect.objectContaining({
        type: DNA_ADD_TYPE,
        label: 'New model',
        data: expect.objectContaining({ band: 'models', name: 'models', placeholder: true }),
      }),
    ]);
    expect((await seed({})).nodes).toEqual([]);
  });
});
