/**
 * The AD4M QueryAdapter: what `plan` accepts, and the `scope` to `parent` predicate resolution.
 */

import type { EntityManifestEntry } from '@we/backend-ad4m';
import { createAd4mQueryAdapter } from '@we/backend-ad4m';
import { CONTAINMENT_PREDICATE, type Filter, type IncludeMap, type QueryIR, type Scope } from '@we/backend-shared';
import { describe, expect, it } from 'vitest';

// A minimal perspective manifest: Conversation has a `subgroupEntities` relation bound to a predicate.
const MODELS: EntityManifestEntry[] = [
  {
    name: 'Conversation',
    targetClass: 'flux://conversation',
    properties: [
      {
        name: 'subgroupEntities',
        predicate: 'ad4m://has_child',
        type: 'uri',
        isCollection: true,
        required: false,
        writable: true,
        relatedEntity: 'ConversationSubgroup',
      },
    ],
  },
];
const adapter = createAd4mQueryAdapter(() => MODELS);

const base = (extra: Partial<QueryIR>): QueryIR => ({ irVersion: 1, entity: 'Post', ...extra });

describe('adapter.plan — native cases (no gaps)', () => {
  it('scalar filter + single property sort + limit pushes down fully', () => {
    const ir = base({
      filter: { field: 'status', op: 'eq', value: 'active' },
      sort: [{ by: 'createdAt', dir: 'desc' }],
      page: { limit: 20 },
    });
    expect(adapter.plan(ir).gaps).toEqual([]);
  });

  it('a range bound is native, for a number and for a string', () => {
    expect(adapter.plan(base({ filter: { field: 'price', op: 'gte', value: 10 } })).gaps).toEqual([]);
    expect(adapter.plan(base({ filter: { field: 'dueDate', op: 'lt', value: '2026-10-01' } })).gaps).toEqual([]);
  });

  it('`exists` is native', () => {
    expect(adapter.plan(base({ filter: { field: 'retired', op: 'exists', value: false } })).gaps).toEqual([]);
  });

  it('a relation quantifier is native — it compiles to a SPARQL EXISTS group', () => {
    expect(adapter.plan(base({ filter: { rel: 'comments', op: 'none' } })).gaps).toEqual([]);
    expect(
      adapter.plan(base({ filter: { rel: 'comments', op: 'some', where: { field: 'body', op: 'eq', value: 'x' } } }))
        .gaps,
    ).toEqual([]);
  });

  it('a projection-count sort WITH a limit is native (AD4M pushes it down)', () => {
    const ir = base({
      sort: [{ by: '$likeCount', dir: 'desc' }],
      page: { limit: 20 },
      aggregate: [{ as: '$likeCount', over: 'likes', fn: 'count' }],
    });
    expect(adapter.plan(ir).gaps).toEqual([]);
  });
});

describe('adapter.plan — combined shapes', () => {
  it('OR in where with a sort', () => {
    const ir = base({
      filter: {
        or: [
          { field: 'a', op: 'eq', value: 1 },
          { field: 'b', op: 'eq', value: 2 },
        ],
      },
      sort: [{ by: 'createdAt', dir: 'desc' }],
      page: { limit: 20 },
    });
    expect(adapter.plan(ir).gaps).toEqual([]);
  });

  it('a sort by a projection or by a relation path needs no limit', () => {
    const counted = base({
      sort: [{ by: '$likeCount', dir: 'desc' }],
      aggregate: [{ as: '$likeCount', over: 'likes', fn: 'count' }],
    });
    expect(adapter.plan(counted).gaps).toEqual([]);
    expect(adapter.plan(base({ sort: [{ by: 'location.country', dir: 'asc' }] })).gaps).toEqual([]);
  });

  it('a projection takes a field list and any filter, at any depth', () => {
    const filter: Filter = { rel: 'author', op: 'some', where: { field: 'name', op: 'eq', value: 'a' } };
    const projection = { over: 'replies', select: ['body'], filter };
    const includes: IncludeMap[] = [{ $latest: projection }, { children: { include: { $latest: projection } } }];
    for (const include of includes) expect(adapter.plan(base({ include })).gaps).toEqual([]);
    expect(adapter.plan(base({ aggregate: [{ as: '$n', over: 'replies', fn: 'count', filter }] })).gaps).toEqual([]);
  });

  it('no sort → no gaps even under OR', () => {
    const ir = base({
      filter: {
        or: [
          { field: 'a', op: 'eq', value: 1 },
          { field: 'b', op: 'eq', value: 2 },
        ],
      },
    });
    expect(adapter.plan(ir).gaps).toEqual([]);
  });

  it('an implicit conjunction (sibling where keys) with a sort', () => {
    // Regression: `where: { a, b }` compiles to an `and` node, which an IR-level `'and' in filter`
    // check mistook for an explicit combinator — flagging a gap on the most ordinary query shape
    // there is and breaking the post list. It lowers back to sibling keys.
    const ir = base({
      filter: {
        and: [
          { field: 'type', op: 'eq', value: 'root' },
          { field: 'textContent', op: 'contains', value: 'x' },
        ],
      },
      sort: [{ by: 'createdAt', dir: 'desc' }],
      page: { limit: 20 },
    });
    expect(adapter.plan(ir).gaps).toEqual([]);
  });
});

describe('adapter.lower', () => {
  it('lowers to the flat dialect and omits `model` (selected via getEntity separately)', () => {
    const opts = adapter.lower(base({ filter: { field: 'status', op: 'eq', value: 'active' }, page: { limit: 5 } }));
    expect(opts).not.toHaveProperty('model');
    expect(opts).toMatchObject({ where: { status: 'active' }, limit: 5 });
  });
});

describe('adapter.lower — select', () => {
  it('keeps the field list under `select`, at the root and on a relation sub-query', () => {
    const opts = adapter.lower(
      base({
        select: ['title'],
        include: { signals: { select: ['value'] } },
        aggregate: [{ fn: 'count', over: 'signals', as: '$signalCount' }],
      }),
    ) as Record<string, unknown>;
    expect(opts.select).toEqual(['title']);
    const include = opts.include as Record<string, Record<string, unknown>>;
    expect(include.signals).toMatchObject({ select: ['value'] });
    expect(include.$signalCount).toEqual({ from: 'signals', count: true });
  });

  it('asks for every field when nothing is selected', () => {
    expect(adapter.lower(base({}))).not.toHaveProperty('select');
  });
});

describe('adapter.lower — scope → parent (Tier-2 adapter-rewrite)', () => {
  const scopedIr = (): QueryIR => ({
    irVersion: 1,
    entity: 'ConversationSubgroup',
    scope: { anchor: 'Conversation', via: 'subgroupEntities', anchorId: 'c1' },
  });

  it('resolves scope.via on scope.anchor to the relation predicate → AD4M parent form', () => {
    const opts = adapter.lower(scopedIr());
    expect(opts).toMatchObject({ parent: { id: 'c1', predicate: 'ad4m://has_child' } });
    expect(opts).not.toHaveProperty('scope'); // consumed, not passed through
    expect(opts).not.toHaveProperty('model');
  });

  it('plan treats scope as native (AD4M does drill-down)', () => {
    expect(adapter.plan(scopedIr()).gaps).toEqual([]);
  });

  it('stores a core containment scope under AD4M’s has_child, whichever form it lowers to', () => {
    // A core entry names containment by its neutral key; the query has to read the predicate the
    // models wrote, or every drill-down into a container answers empty.
    const core = createAd4mQueryAdapter(() => [
      {
        name: 'CollectionBlock',
        targetClass: 'we://collection_block',
        properties: [
          {
            name: 'children',
            predicate: CONTAINMENT_PREDICATE,
            type: 'uri',
            isCollection: true,
            required: false,
            writable: true,
          },
        ],
      },
    ]);
    const scoped = (extra: Partial<Scope> = {}): QueryIR => ({
      irVersion: 1,
      entity: 'TextBlock',
      scope: { anchor: 'CollectionBlock', via: 'children', anchorId: 'c1', ...extra },
    });
    expect(core.lower(scoped())).toMatchObject({ parent: { id: 'c1', predicate: 'ad4m://has_child' } });
    expect(core.lower(scoped({ levels: [10, 5] }))).toMatchObject({
      parent: { ids: ['c1'], predicate: 'ad4m://has_child', levels: [10, 5] },
    });
  });

  it('asks incoming links for a reverse relation — a belongsTo’s children point at the anchor', () => {
    /*
      `Author.posts` is declared `belongsToMany`: the link lives on the post (`post.author →
      author`), so the author's posts arrive over the anchor's *incoming* links. The plain
      `{ id, predicate }` form walks only the outgoing ones and would answer every belongsTo
      drill with nothing — which is exactly what a relation tree pulling `Author.posts`
      children saw on AD4M. The traverse form carries `direction: 'in'`.
    */
    const withReverse = createAd4mQueryAdapter(() => [
      {
        name: 'Author',
        targetClass: 'flux://author',
        properties: [
          {
            name: 'posts',
            predicate: 'flux://wrote',
            type: 'uri',
            isCollection: true,
            required: false,
            writable: true,
            relatedEntity: 'Post',
            reverse: true,
          },
        ],
      },
    ]);
    const opts = withReverse.lower({
      irVersion: 1,
      entity: 'Post',
      scope: { anchor: 'Author', via: 'posts', anchorId: 'a1' },
    });
    expect(opts).toMatchObject({ parent: { ids: ['a1'], predicate: 'flux://wrote', direction: 'in' } });
  });

  it('reads an inbound scope through the result’s own relation when the anchor does not declare it', () => {
    /*
      "What points at this topic through `about`": `about` is the position's field, not the topic's.
      `direction: 'in'` reads `result --via--> anchor`, so `via` belongs to the entity being read —
      looked up on the anchor alone, the graph's backward read (`entityExpander`) threw for every
      relation a class holds toward another.
    */
    const inbound = createAd4mQueryAdapter(() => [
      { name: 'Topic', targetClass: 'x://topic', properties: [] },
      {
        name: 'Position',
        targetClass: 'x://position',
        properties: [
          {
            name: 'about',
            predicate: 'x://about',
            type: 'uri',
            isCollection: true,
            required: false,
            writable: true,
            relatedEntity: 'Topic',
          },
        ],
      },
    ]);
    const opts = inbound.lower({
      irVersion: 1,
      entity: 'Position',
      scope: { anchor: 'Topic', via: 'about', anchorId: ['t1', 't2'], direction: 'in' },
    });
    expect(opts).toMatchObject({ parent: { ids: ['t1', 't2'], predicate: 'x://about', direction: 'in' } });
  });

  it('reads an inbound scope through the result’s relation when anchor and result both declare the name', () => {
    // Both classes hold an `about`, over different predicates. `result --about--> anchor` is the result's.
    const prop = (predicate: string, relatedEntity: string) => ({
      name: 'about',
      predicate,
      type: 'uri' as const,
      isCollection: true,
      required: false,
      writable: true,
      relatedEntity,
    });
    const both = createAd4mQueryAdapter(() => [
      { name: 'Topic', targetClass: 'x://topic', properties: [prop('x://topic_about', 'Topic')] },
      { name: 'Position', targetClass: 'x://position', properties: [prop('x://position_about', 'Topic')] },
    ]);
    const opts = both.lower({
      irVersion: 1,
      entity: 'Position',
      scope: { anchor: 'Topic', via: 'about', anchorId: ['t1'], direction: 'in' },
    });
    expect(opts).toMatchObject({ parent: { predicate: 'x://position_about', direction: 'in' } });
  });

  it('reads, for a scope naming no anchor, the relation called `via` that holds the query entity', () => {
    const rel = (predicate: string, relatedEntity: string) => ({
      name: 'sections',
      predicate,
      type: 'uri' as const,
      isCollection: true,
      required: false,
      writable: true,
      relatedEntity,
    });
    const models = (...entries: Array<[string, ReturnType<typeof rel>]>) =>
      createAd4mQueryAdapter(() =>
        entries.map(([name, property]) => ({ name, targetClass: `x://${name}`, properties: [property] })),
      );
    const scoped = (scope: Partial<Scope> = {}): QueryIR => ({
      irVersion: 1,
      entity: 'Section',
      scope: { via: 'sections', anchorId: 'r1', ...scope },
    });

    // One entity's `sections` holds sections; another's of the same name holds something else.
    const one = models(['Book', rel('x://book_sections', 'Section')], ['Shelf', rel('x://shelf_sections', 'Shelf')]);
    expect(one.lower(scoped())).toMatchObject({ parent: { id: 'r1', predicate: 'x://book_sections' } });
    // Two that agree on the predicate are one relation.
    const agree = models(['Book', rel('x://sections', 'Section')], ['Part', rel('x://sections', 'Section')]);
    expect(agree.lower(scoped())).toMatchObject({ parent: { predicate: 'x://sections' } });
    // Two that disagree are ambiguous, and refused rather than read along the first found.
    const disagree = models(
      ['Book', rel('x://book_sections', 'Section')],
      ['Part', rel('x://part_sections', 'Section')],
    );
    expect(() => disagree.lower(scoped())).toThrow(/ambiguous/);
    // A named anchor still decides, whatever else declares the name.
    expect(disagree.lower(scoped({ anchor: 'Part' }))).toMatchObject({ parent: { predicate: 'x://part_sections' } });
  });

  it('refuses a scope naming no anchor where a forward and a reverse relation share the predicate', () => {
    // `Folder.items` writes `x://holds`; `Note.items` reads the same link from the other end. Asked
    // which Notes are in `r1`'s items, one reading looks at r1's outgoing links and the other at its
    // incoming ones.
    const rel = (reverse: boolean) => ({
      name: 'items',
      predicate: 'x://holds',
      type: 'uri' as const,
      isCollection: true,
      required: false,
      writable: !reverse,
      relatedEntity: 'Note',
      ...(reverse ? { reverse: true, reverseOf: 'folder' } : {}),
    });
    const both = createAd4mQueryAdapter(() => [
      { name: 'Folder', targetClass: 'x://Folder', properties: [rel(false)] },
      { name: 'Note', targetClass: 'x://Note', properties: [rel(true)] },
    ]);
    const ir: QueryIR = { irVersion: 1, entity: 'Note', scope: { via: 'items', anchorId: 'r1' } };
    expect(() => both.lower(ir)).toThrow(/ambiguous.*opposite ends/);
    // One direction alone reads that direction.
    const forward = createAd4mQueryAdapter(() => [
      { name: 'Folder', targetClass: 'x://Folder', properties: [rel(false)] },
      { name: 'Binder', targetClass: 'x://Binder', properties: [rel(false)] },
    ]);
    expect(forward.lower(ir)).toMatchObject({ parent: { id: 'r1', predicate: 'x://holds' } });
    const backward = createAd4mQueryAdapter(() => [{ name: 'Note', targetClass: 'x://Note', properties: [rel(true)] }]);
    expect(backward.lower(ir)).toMatchObject({ parent: { ids: ['r1'], predicate: 'x://holds', direction: 'in' } });
  });

  it('throws (surfaced, not silent) when the relation is not in the manifest', () => {
    const ir: QueryIR = {
      irVersion: 1,
      entity: 'X',
      scope: { anchor: 'Conversation', via: 'nope', anchorId: 'c1' },
    };
    expect(() => adapter.lower(ir)).toThrow(/cannot resolve scope/);
  });
});

describe('adapter.lower — an inbound scope through the result’s own to-one', () => {
  it('is a parent walk, like any other scope', () => {
    const positions = createAd4mQueryAdapter(() => [
      { name: 'Topic', targetClass: 'x://Topic', properties: [] },
      {
        name: 'Position',
        targetClass: 'x://Position',
        properties: [
          {
            name: 'about',
            predicate: 'x://about',
            type: 'uri',
            isCollection: false,
            required: false,
            writable: true,
            relatedEntity: 'Topic',
          },
        ],
      },
    ]);
    const opts = positions.lower({
      irVersion: 1,
      entity: 'Position',
      scope: { anchor: 'Topic', via: 'about', anchorId: ['t1', 't2'], direction: 'in' },
    }) as Record<string, unknown>;
    expect(opts.parent).toEqual({ ids: ['t1', 't2'], predicate: 'x://about', direction: 'in' });
    expect(opts).not.toHaveProperty('where');
  });
});
