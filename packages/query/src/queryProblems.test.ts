import { describe, expect, it } from 'vitest';

import { compileQuery, type FlatQuery } from './queryCompiler';
import { queryProblems } from './queryProblems';

const at = (query: Record<string, unknown>, templated = false) =>
  queryProblems({ entity: 'Post', ...query }, { templated }).map(({ path }) => path.join('.'));

describe('queryProblems', () => {
  it('finds nothing in a query that uses every key and operator there is', () => {
    const every = {
      where: {
        a: 1,
        b: null,
        c: ['x'],
        d: { eq: 1 },
        e: { not: [1] },
        f: { contains: 'x', startsWith: 'y', endsWith: 'z' },
        g: { gt: 1, gte: 1, lt: 1, lte: 1 },
        h: { exists: false },
        i: { some: { j: { none: {} } } },
        AND: [{}, { NOT: {} }],
        OR: [],
      },
      order: { a: 'asc' },
      limit: 1,
      offset: 0,
      select: ['a'],
      subscribe: false,
      count: false,
      scope: { via: 'r', anchorId: 'x', anchor: 'T', direction: 'out', levels: [1] },
      include: {
        r: true,
        s: { where: {}, order: {}, limit: 1, offset: 1, select: [], include: { $n: { from: 't', count: true } } },
        $one: { from: 'r', where: {}, order: {}, select: [], limit: 1 },
        $all: { from: 'r', count: true, transitive: true, where: {} },
      },
    };
    expect(at(every)).toEqual([]);
  });

  it('names the key nobody reads, wherever it is', () => {
    expect(at({ wher: {} })).toEqual(['wher']);
    expect(at({ where: { a: { in: ['x'] } } })).toEqual(['where.a.in']);
    expect(at({ where: { a: { not: 1, nott: 2 } } })).toEqual(['where.a.nott']);
    expect(at({ where: { OR: [{}, { NOT: { a: { like: 'x' } } }] } })).toEqual(['where.OR.1.NOT.a.like']);
    expect(at({ where: { r: { some: { a: { is: 1 } } } } })).toEqual(['where.r.some.a.is']);
    expect(at({ where: { a: {} } })).toEqual(['where.a']);
    expect(at({ include: { r: { include: { s: { wher: {} } } } } })).toEqual(['include.r.include.s.wher']);
    expect(at({ include: { $n: { from: 'r', count: true, limit: 2 } } })).toEqual(['include.$n.limit']);
    expect(at({ include: { $n: { from: 'r', offset: 2 } } })).toEqual(['include.$n.offset']);
    expect(at({ scope: { via: 'r', anchorId: 'x', depth: 2 } })).toEqual(['scope.depth']);
    expect(at({ scope: { via: 'r', anchorId: 'x', transitive: true, levels: [1] } })).toEqual(['scope.levels']);
  });

  it('finds a per-anchor bound on a walk of more than one step', () => {
    const scope = { via: 'r', anchorId: 'x', limitPerAnchor: 1 };
    expect(at({ scope })).toEqual([]);
    expect(at({ scope: { ...scope, transitive: false } })).toEqual([]);
    expect(at({ scope: { ...scope, transitive: true } })).toEqual(['scope.limitPerAnchor']);
    expect(at({ scope: { ...scope, levels: [2] } })).toEqual(['scope.limitPerAnchor']);
  });

  it('finds a clause that is not one', () => {
    expect(at({ where: 'x' })).toEqual(['where']);
    expect(at({ where: { OR: 'x' } })).toEqual(['where.OR']);
    expect(at({ where: { AND: [undefined] } })).toEqual(['where.AND.0']);
    expect(at({ where: { NOT: [] } })).toEqual(['where.NOT']);
    expect(at({ where: { r: { some: undefined } } })).toEqual(['where.r.some']);
  });

  it('takes a key holding undefined as one not given', () => {
    expect(at({ after: undefined, include: { r: { over: undefined } } })).toEqual([]);
  });

  it('takes an expression for any value, in a template and nowhere else', () => {
    const $ = { $: 'local.x' };
    const query = { where: { a: $, b: { not: $ }, OR: [$], NOT: $ }, include: { r: $ }, scope: $, limit: $ };
    expect(at(query, true)).toEqual([]);
    expect(at({ where: { a: { $: 'x', in: 1 }, b: { in: $ } } }, true)).toEqual(['where.b.in']);
    expect(at({ where: { a: $ } })).toEqual(['where.a.$']);
  });
});

describe('compileQuery over a query with a key nobody reads', () => {
  it('lists it as unsupported rather than compiling the rest', () => {
    const pager = { entity: 'Post', limit: 10, after: 'cursor' } as FlatQuery;
    expect(compileQuery(pager).unsupported).toEqual([expect.stringMatching(/^after: paging by cursor/)]);
    expect(compileQuery({ entity: 'Post', count: true } as FlatQuery).unsupported).toHaveLength(1);
    expect(compileQuery({ entity: 'Post', wheer: { a: 1 } } as FlatQuery).unsupported).toHaveLength(1);
  });
});
