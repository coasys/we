/**
 * The static seed: a graph drawn from its options, reading nothing.
 */
import type { ExpanderContext } from '@we/graph-protocol';
import { clusterAddress } from '@we/graph-protocol';
import { describe, expect, it, vi } from 'vitest';

import { defaultExpanders } from './index';
import { STATIC_TYPE, staticSeed } from './static';

function context(): ExpanderContext & { query: ReturnType<typeof vi.fn> } {
  return {
    query: vi.fn(async () => []),
    defaultDataset: () => null,
    models: () => [],
    warn: vi.fn(),
  } as unknown as ExpanderContext & { query: ReturnType<typeof vi.fn> };
}

describe('staticSeed', () => {
  it('draws the nodes and edges it is given, and reads nothing', async () => {
    const ctx = context();
    const result = await staticSeed().seed(
      {
        nodes: [
          { id: 'records', label: 'Records', type: 'spec', data: { layer: 'core', version: '0.1' } },
          { id: 'query', label: 'Query', type: 'spec' },
        ],
        edges: [{ source: 'query', target: 'records', type: 'builds-on', label: 'builds on' }],
      },
      ctx,
    );
    const records = clusterAddress('spec', 'records');
    const query = clusterAddress('spec', 'query');
    expect(result.nodes).toEqual([
      {
        id: records,
        kind: 'cluster',
        type: 'spec',
        label: 'Records',
        data: { layer: 'core', version: '0.1' },
        leaf: true,
        source: 'static',
      },
      { id: query, kind: 'cluster', type: 'spec', label: 'Query', leaf: true, source: 'static' },
    ]);
    expect(result.edges).toEqual([
      { id: `${query}|builds-on|${records}`, source: query, target: records, type: 'builds-on', label: 'builds on' },
    ]);
    expect(ctx.query).not.toHaveBeenCalled();
  });

  it('drops an edge to a node it was not given, so a caller can filter the nodes alone', async () => {
    const result = await staticSeed().seed(
      { nodes: [{ id: 'a' }], edges: [{ source: 'a', target: 'gone' }] },
      context(),
    );
    expect(result.nodes.map((n) => n.id)).toEqual([clusterAddress(STATIC_TYPE, 'a')]);
    expect(result.edges).toEqual([]);
  });

  it('keeps only scalars in data, the first of two nodes with one id, and labels a node by its id', async () => {
    const result = await staticSeed().seed(
      {
        nodes: [
          { id: 'a', data: { n: 1, ok: true, none: null, list: [1], nested: { x: 1 } } },
          { id: 'a', label: 'Second' },
        ],
      },
      context(),
    );
    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0].label).toBe('a');
    expect(result.nodes[0].data).toEqual({ n: 1, ok: true, none: null });
  });

  it('draws nothing from no options', async () => {
    expect(await staticSeed().seed(undefined, context())).toEqual({ nodes: [], edges: [], total: 0 });
  });

  it('is among the default seeds', () => {
    expect(defaultExpanders().seeds.map((s) => s.id)).toContain('static');
  });
});
