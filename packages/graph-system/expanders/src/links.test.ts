/**
 * The links expander, against a fake data layer. What is worth pinning: one read per node, asking only
 * the link relations the class declares; every line drawn holder → held whichever end the walk stood
 * on; and the direction narrowing what is asked.
 */
import type { EntityShape, ExpanderContext, ExpanderQuery } from '@we/graph-protocol';
import { entityAddress } from '@we/graph-protocol';
import { describe, expect, it, vi } from 'vitest';

import { linksExpander } from './links';

const LINKS = [
  { name: 'children', target: '', cardinality: 'many' as const },
  { name: 'partOf', target: '', cardinality: 'one' as const, reverse: true },
  { name: 'responses', target: '', cardinality: 'many' as const },
  { name: 'respondsTo', target: '', cardinality: 'one' as const, reverse: true },
];

const SHAPES: EntityShape[] = [
  { name: 'Proposal', properties: [{ name: 'title', type: 'string' }], relations: LINKS },
  {
    name: 'CollectionBlock',
    properties: [
      { name: 'title', type: 'string' },
      { name: 'textContent', type: 'string' },
    ],
    relations: LINKS,
    nameProperty: 'title',
  },
  { name: 'Placement', properties: [], relations: LINKS },
  { name: 'Plain', properties: [{ name: 'title', type: 'string' }], relations: [] },
];

function contextWith(row: Record<string, unknown> | undefined) {
  const warnings: string[] = [];
  const query = vi.fn(async (_request: ExpanderQuery) => (row ? [row] : []));
  const context: ExpanderContext = {
    query,
    defaultDataset: () => 'ds',
    models: () => SHAPES,
    warn: (message) => warnings.push(message),
  };
  return { context, query, warnings };
}

const typed = (type: string, row: Record<string, unknown>) => ({ ...row, __subjectClass: type });
const PROPOSAL = entityAddress('ds', 'Proposal', 'p1');

describe('linksExpander', () => {
  it('reads every link the class declares in one read, and draws each line from holder to held', async () => {
    const { context, query } = contextWith({
      id: 'p1',
      responses: [typed('CollectionBlock', { id: 'r1', textContent: 'Yes to yellow' })],
      partOf: typed('CollectionBlock', { id: 'space', textContent: 'Larch House' }),
      children: [],
      respondsTo: null,
    });

    const result = await linksExpander().expand({ id: PROPOSAL, direction: 'both' }, context);

    expect(query).toHaveBeenCalledTimes(1);
    expect(query.mock.calls[0][0].include).toEqual({ children: true, partOf: true, responses: true, respondsTo: true });
    const reply = entityAddress('ds', 'CollectionBlock', 'r1');
    const space = entityAddress('ds', 'CollectionBlock', 'space');
    expect(result.nodes.map((n) => n.label)).toEqual(['Larch House', 'Yes to yellow']);
    expect(result.edges.map((e) => [e.source, e.type, e.target])).toEqual([
      [space, 'children', PROPOSAL],
      [PROPOSAL, 'responses', reply],
    ]);
  });

  it('asks only the forward links going out, and only the reverse ones coming in', async () => {
    const out = contextWith({ id: 'p1' });
    await linksExpander().expand({ id: PROPOSAL, direction: 'out' }, out.context);
    expect(out.query.mock.calls[0][0].include).toEqual({ children: true, responses: true });

    const inward = contextWith({ id: 'p1' });
    await linksExpander().expand({ id: PROPOSAL, direction: 'in' }, inward.context);
    expect(inward.query.mock.calls[0][0].include).toEqual({ partOf: true, respondsTo: true });
  });

  it('reads nothing for a class that declares no links, and never draws a placement', async () => {
    const plain = contextWith({ id: 'x' });
    const none = await linksExpander().expand(
      { id: entityAddress('ds', 'Plain', 'x'), direction: 'both' },
      plain.context,
    );
    expect(plain.query).not.toHaveBeenCalled();
    expect(none.nodes).toEqual([]);

    const { context } = contextWith({ id: 'p1', children: [typed('Placement', { id: 'pl' })] });
    const result = await linksExpander().expand({ id: PROPOSAL, direction: 'out' }, context);
    expect(result.nodes).toEqual([]);
  });

  it('captions a record that leaves its name empty with what it says', async () => {
    const { context } = contextWith({
      id: 'p1',
      responses: [typed('CollectionBlock', { id: 'r1', title: '', textContent: 'Whose cat?' })],
    });
    const result = await linksExpander().expand({ id: PROPOSAL, direction: 'out' }, context);
    expect(result.nodes[0].label).toBe('Whose cat?');
  });

  it('reports a linked record that came back without a type rather than dropping it in silence', async () => {
    const { context, warnings } = contextWith({ id: 'p1', responses: ['r1'] });
    const result = await linksExpander().expand({ id: PROPOSAL, direction: 'out' }, context);
    expect(result.nodes).toEqual([]);
    expect(warnings[0]).toMatch(/without a type/);
  });
});
