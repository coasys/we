/**
 * Canvas seed tests.
 *
 * The failures here are the quiet kind. A placement that does not reach its node leaves a card at
 * the origin, which looks like a layout that ignored the data rather than a lookup that missed. A
 * placed type nobody listed is simply never queried, so a community's own model is absent from a
 * canvas with nothing to say it was skipped. And a `Placement` drawn as a node puts a dot on the
 * canvas for every card, which reads as duplicate content.
 */
import type { EntityShape, ExpanderContext, ExpanderQuery } from '@we/graph-protocol';
import { NODE_TYPE_KEY } from '@we/graph-protocol';
import { describe, expect, it } from 'vitest';

import { canvasSeed, PLACEMENT_UNSET } from './canvas';
import { readRelations } from './relations';
import { weighSignals } from './weighing';

const SHAPES: EntityShape[] = [
  {
    name: 'CollectionBlock',
    identityProperty: 'title',
    properties: [{ name: 'title', type: 'string' }],
    // The `WeNode` relations, untyped: what `counts` is asked over. `Sighting` below deliberately
    // has none, which is the case that must not take a type off the canvas.
    relations: [
      { name: 'signals', target: 'Signal', cardinality: 'many' },
      { name: 'responses', target: '', cardinality: 'many' },
    ],
  },
  { name: 'TaskBlock', identityProperty: 'title', properties: [{ name: 'title', type: 'string' }], relations: [] },
  {
    name: 'Sighting',
    identityProperty: 'name',
    properties: [{ name: 'name', type: 'string' }],
    relations: [],
  },
  { name: 'CodeBlock', identityProperty: 'title', properties: [{ name: 'title', type: 'string' }], relations: [] },
  {
    name: 'TypeStyle',
    identityProperty: 'nodeType',
    properties: [
      { name: 'nodeType', type: 'string' },
      { name: 'color', type: 'string' },
    ],
    relations: [],
  },
  {
    name: 'ImageBlock',
    identityProperty: 'src',
    properties: [
      { name: 'src', type: 'string' },
      // The picture's own pixel size, which is exactly what a placement's `width` must not collide
      // with — see the namespacing test below.
      { name: 'width', type: 'number' },
      { name: 'height', type: 'number' },
    ],
    relations: [],
  },
  {
    name: 'Relationship',
    identityProperty: 'label',
    properties: [
      { name: 'label', type: 'string' },
      { name: 'sourceType', type: 'string' },
      { name: 'targetType', type: 'string' },
    ],
    relations: [
      { name: 'source', target: '', cardinality: 'one' },
      { name: 'target', target: '', cardinality: 'one' },
      { name: 'signals', target: 'Signal', cardinality: 'many' },
      { name: 'responses', target: '', cardinality: 'many' },
    ],
  },
  {
    name: 'EdgeRoute',
    properties: [
      { name: 'sourceAnchor', type: 'string' },
      { name: 'targetAnchor', type: 'string' },
      { name: 'points', type: 'string' },
    ],
    relations: [{ name: 'connection', target: '', cardinality: 'one' }],
  },
  {
    name: 'Placement',
    properties: [
      { name: 'nodeType', type: 'string' },
      { name: 'x', type: 'number' },
      { name: 'y', type: 'number' },
    ],
    relations: [{ name: 'node', target: '', cardinality: 'one' }],
  },
  // A subject-class model the way interpreted records arrive: every link is a typed relation on the
  // instances themselves, and no `Relationship` rows exist for any of it.
  {
    name: 'DiscussionTopic',
    identityProperty: 'title',
    properties: [{ name: 'title', type: 'string' }],
    relations: [
      { name: 'agendaItem', target: 'AgendaItem', cardinality: 'one' },
      { name: 'subTopicOf', target: 'DiscussionTopic', cardinality: 'one' },
    ],
  },
  {
    name: 'AgendaItem',
    identityProperty: 'title',
    properties: [{ name: 'title', type: 'string' }],
    relations: [],
  },
  {
    name: 'Position',
    identityProperty: 'text',
    properties: [{ name: 'text', type: 'string' }],
    relations: [{ name: 'about', target: 'DiscussionTopic', cardinality: 'one' }],
  },
  // A parent-held list: `Thread.posts` names its children, so the children carry the foreign key
  // (`__Thread_posts`, the way the backend stores it) and are found through a `scope` read.
  {
    name: 'Thread',
    identityProperty: 'title',
    properties: [{ name: 'title', type: 'string' }],
    relations: [{ name: 'posts', target: 'Post', cardinality: 'many' }],
  },
  {
    name: 'Post',
    identityProperty: 'text',
    properties: [{ name: 'text', type: 'string' }],
    relations: [{ name: 'comments', target: 'Comment', cardinality: 'many' }],
  },
  // A `belongsToOne`: `Comment.post` reads the `Post.comments` link from the other end.
  {
    name: 'Comment',
    identityProperty: 'text',
    properties: [{ name: 'text', type: 'string' }],
    relations: [{ name: 'post', target: 'Post', cardinality: 'one', reverse: true }],
  },
  // A reverse (belongsTo) relation whose forward nothing declares — never followed.
  {
    name: 'Author',
    identityProperty: 'name',
    properties: [{ name: 'name', type: 'string' }],
    relations: [{ name: 'posts', target: 'Post', cardinality: 'many', reverse: true }],
  },
];

/**
 * Rows by entity, answered the two ways a canvas asks for them.
 *
 * A drill-down is answered only for the canvas being asked about; a `where: { id: [...] }` is
 * answered by set membership, which is what the backend does with a bare array. The fake has to know
 * both, because the canvas's whole design is that placement and containment are different questions —
 * one that only answered drill-downs would make a placed-but-unowned record look unreachable when it
 * is precisely the case the split exists for.
 */
function answer(
  tables: Record<string, Record<string, unknown>[]>,
  request: ExpanderQuery,
  canvas: string,
): Record<string, unknown>[] {
  const several = Array.isArray(request.entity);
  const where = request.where as Record<string, unknown> | undefined;
  const withCards = Boolean((request.include as { node?: unknown } | undefined)?.node);
  // Bounded the way a backend bounds a read: `limit` over the whole list, several kinds or one.
  const cut = (rows: Record<string, unknown>[]) =>
    typeof request.limit === 'number' ? rows.slice(0, request.limit) : rows;
  return cut(
    (several ? (request.entity as string[]) : [request.entity as string]).flatMap((entity) => {
      let rows = tables[entity] ?? [];
      if (where) {
        // A bare array is set membership, on a relation field as much as on `id` — the backend
        // emits a SPARQL `VALUES` clause either way.
        rows = rows.filter((row) =>
          Object.entries(where).every(([field, expected]) =>
            Array.isArray(expected) ? expected.includes(row[field]) : row[field] === expected,
          ),
        );
      } else if (request.scope && request.scope.anchorId !== canvas) {
        /*
        A scope read past the canvas is a relation pull. Inbound — what the row's own `via` points
        at — is the shared reader's backward read, over every anchor at once; outbound is the
        anchor's own list, which the backend keeps as a foreign key on the child's row.
      */
        const { anchor, via, direction } = request.scope;
        const anchors = ([] as (string | number)[]).concat(request.scope.anchorId).map(String);
        rows =
          direction === 'in'
            ? rows.filter((row) =>
                ([] as unknown[]).concat(row[via] ?? []).some((value) => anchors.includes(idOf(value))),
              )
            : rows.filter(
                (row) => anchors.includes(row[`__${anchor}_${via}`] as string) || anchors.includes(row[via] as string),
              );
      }
      // A forward read's includes, hydrated the way the backend does: the row's own field, else the
      // children holding the foreign key the relation writes.
      if (where && request.include && !several) {
        rows = rows.map((row) => hydrate(tables, entity, row, request.include as Record<string, unknown>));
      }
      // A placement's `node` is an untyped to-one, so an include reads it as whatever kind it is.
      if (withCards && entity === 'Placement') rows = rows.map((row) => ({ ...row, node: cardFor(tables, row.node) }));
      // A read over several kinds says which each row was read as.
      return several ? rows.map((row) => ({ ...row, [NODE_TYPE_KEY]: entity })) : rows;
    }),
  );
}

const idOf = (value: unknown) =>
  typeof value === 'string' ? value : String((value as { id?: unknown } | null)?.id ?? '');

/** A row with each included relation that names its target class read as the records it holds. */
function hydrate(
  tables: Record<string, Record<string, unknown>[]>,
  entity: string,
  row: Record<string, unknown>,
  include: Record<string, unknown>,
): Record<string, unknown> {
  const out = { ...row };
  const shape = SHAPES.find((s) => s.name === entity);
  for (const name of Object.keys(include)) {
    const relation = shape?.relations.find((r) => r.name === name);
    if (!relation?.target) continue;
    const rows = tables[relation.target] ?? [];
    const held = row[name];
    const byKey = rows.filter((candidate) => candidate[`__${entity}_${name}`] === row.id);
    const listed =
      held === undefined
        ? byKey
        : ([] as unknown[]).concat(held).map((value) => rows.find((r) => r.id === idOf(value)) ?? value);
    out[name] = relation.cardinality === 'many' ? listed : (listed[0] ?? held);
  }
  return out;
}

/** The record a placement names, as the kind it is — or nothing, for one that is not there. */
function cardFor(tables: Record<string, Record<string, unknown>[]>, id: unknown) {
  for (const [entity, rows] of Object.entries(tables)) {
    if (entity === 'Placement') continue;
    const row = rows.find((candidate) => candidate.id === id);
    if (row) return { ...row, [NODE_TYPE_KEY]: entity };
  }
  return null;
}

function context(tables: Record<string, Record<string, unknown>[]>, rounds?: string[][], canvas = 'b1') {
  const asked: string[] = [];
  const warnings: string[] = [];
  /*
    Queries issued in one synchronous burst are one round.

    Answering on a macrotask is what makes that observable: everything a `Promise.all` issues lands
    before the first answer does, so the burst closes exactly when the seed next has to wait. Without
    it a sequential seed and a batched one look identical from here, which is the difference this is
    measuring.
  */
  let round: string[] | null = null;
  const openRound = (entity: string) => {
    if (!rounds) return;
    if (!round) {
      round = [];
      rounds.push(round);
      setTimeout(() => {
        round = null;
      }, 0);
    }
    round.push(entity);
  };

  return {
    asked,
    warnings,
    context: {
      query: async (request: ExpanderQuery) => {
        const entities = Array.isArray(request.entity) ? request.entity : [request.entity];
        asked.push(...entities);
        openRound(entities.join('+'));
        if (rounds) await new Promise((resolve) => setTimeout(resolve, 0));
        return answer(tables, request, canvas);
      },
      defaultDataset: () => 'ds',
      models: () => SHAPES,
      warn: (m: string) => warnings.push(m),
    } as ExpanderContext,
  };
}

describe('canvasSeed', () => {
  it('places a card at the coordinate recorded against the canvas', async () => {
    const { context: ctx } = context({
      Placement: [{ id: 'p1', node: 'c1', nodeType: 'CollectionBlock', x: 120, y: 40 }],
      CollectionBlock: [{ id: 'c1', title: 'Idea' }],
    });

    const { nodes } = await canvasSeed().seed({ canvas: 'b1' }, ctx);
    const card = nodes.find((n) => n.type === 'CollectionBlock');

    // Coordinates land in `data`, which is where the `manual` layout reads them — a seed that
    // returned them anywhere else would only work with a layout written to expect it.
    expect(card?.data).toMatchObject({ x: 120, y: 40 });
  });

  it('returns a contained card that has never been placed, with no coordinate', async () => {
    // A card composed onto a canvas has containment and no placement yet. It must appear — the
    // layout parks it — rather than waiting for somebody to drag it before it exists.
    const { context: ctx } = context({ CollectionBlock: [{ id: 'c1', title: 'Fresh' }] });

    const { nodes } = await canvasSeed().seed({ canvas: 'b1' }, ctx);

    expect(nodes).toHaveLength(1);
    expect(nodes[0].data?.x).toBeUndefined();
  });

  it('loads a placed type nobody listed, so a canvas can hold a model the template never heard of', async () => {
    // The whole reason placements are read first: they *are* the membership, and a community's own
    // models are not in any list a template could have written. Each one brings its card, so the
    // card's kind is never asked for by name at all.
    const { context: ctx, asked } = context({
      Placement: [{ id: 'p1', node: 's1', nodeType: 'Sighting', x: 10, y: 20 }],
      Sighting: [{ id: 's1', name: 'Heron' }],
    });

    const { nodes } = await canvasSeed().seed({ canvas: 'b1' }, ctx);

    expect(asked).not.toContain('Sighting');
    expect(nodes.find((n) => n.type === 'Sighting')?.data).toMatchObject({ x: 10, y: 20 });
  });

  it('counts what people made of a card, in the read that was happening anyway', async () => {
    // One more projection on a query the seed already makes, rather than a subscription per card —
    // which is the difference between a canvas of three hundred cards loading and not.
    const { context: ctx } = context({
      Placement: [{ id: 'p1', node: 'c1', nodeType: 'CollectionBlock', x: 0, y: 0 }],
      CollectionBlock: [{ id: 'c1', title: 'Idea', $signalsCount: 3, $responsesCount: 2 }],
    });

    const { nodes } = await canvasSeed().seed({ canvas: 'b1', counts: ['signals', 'responses'] }, ctx);

    expect(nodes[0].data).toMatchObject({ signalsCount: 3, responsesCount: 2 });
  });

  it('counts what people made of a connection too, so a gesture can tell a discussed line from a bare one', async () => {
    const { context: ctx } = context({
      Placement: [
        { id: 'p1', node: 'c1', nodeType: 'CollectionBlock', x: 0, y: 0 },
        { id: 'p2', node: 'c2', nodeType: 'CollectionBlock', x: 200, y: 0 },
      ],
      CollectionBlock: [
        { id: 'c1', title: 'One' },
        { id: 'c2', title: 'Two' },
      ],
      Relationship: [
        {
          id: 'r1',
          source: 'c1',
          sourceType: 'CollectionBlock',
          target: 'c2',
          targetType: 'CollectionBlock',
          $responsesCount: 2,
          $signalsCount: 0,
        },
      ],
    });

    const { edges } = await canvasSeed().seed(
      { canvas: 'b1', connections: 'Relationship', counts: ['signals', 'responses'] },
      ctx,
    );

    expect(edges[0].data).toMatchObject({ responsesCount: 2 });
    expect(edges[0].data?.signalsCount).toBeUndefined();
  });

  it('leaves a zero out, so a card can ask whether the field is there', async () => {
    const { context: ctx } = context({
      Placement: [{ id: 'p1', node: 'c1', nodeType: 'CollectionBlock', x: 0, y: 0 }],
      CollectionBlock: [{ id: 'c1', title: 'Idea', $signalsCount: 0, $responsesCount: 0 }],
    });

    const { nodes } = await canvasSeed().seed({ canvas: 'b1', counts: ['signals', 'responses'] }, ctx);

    expect(nodes[0].data?.signalsCount).toBeUndefined();
    expect(nodes[0].data?.responsesCount).toBeUndefined();
  });

  it('draws a kind that cannot answer a count, rather than losing it to a refused read', async () => {
    // The cards come through the placements, several kinds in one read, so the counts are asked of
    // every kind and one without the relation simply carries none — where a refusal would take every
    // card of that kind off the canvas, cards, lines and all, to save a number.
    const asked: ExpanderQuery[] = [];
    const { context: ctx } = context({
      Placement: [
        { id: 'p1', node: 'c1', nodeType: 'CollectionBlock', x: 0, y: 0 },
        { id: 'p2', node: 's1', nodeType: 'Sighting', x: 10, y: 10 },
      ],
      CollectionBlock: [{ id: 'c1', title: 'Idea' }],
      Sighting: [{ id: 's1', name: 'Heron' }],
    });
    const query = ctx.query;
    ctx.query = async (request: ExpanderQuery) => {
      asked.push(request);
      return query(request);
    };

    const { nodes } = await canvasSeed().seed({ canvas: 'b1', counts: ['signals', 'responses'] }, ctx);

    const furniture = asked.find((q) => Array.isArray(q.entity) && q.entity.includes('Placement'));
    expect(furniture?.include).toMatchObject({
      node: { include: { $signalsCount: { from: 'signals', count: true } } },
    });
    expect(nodes.find((n) => n.type === 'Sighting')).toBeDefined();
  });

  /*
    `sizeBy` — a card's box from what it holds. Three children lands on the 1.5x step of the
    180x135 base, rounded; a card whose count never arrived is a dot.
  */
  it('stamps the box a card’s children imply, at the step the count earns', async () => {
    const { context: ctx } = context({
      Placement: [{ id: 'p1', node: 'c1', nodeType: 'CollectionBlock', x: 0, y: 0 }],
      CollectionBlock: [{ id: 'c1', title: 'Idea', $childrenCount: 3 }],
    });

    const { nodes } = await canvasSeed().seed({ canvas: 'b1', sizeBy: 'children' }, ctx);

    expect(nodes[0].data).toMatchObject({ sizeForm: 'card', sizeWidth: 270, sizeHeight: 203, sizeScale: 1.5 });
  });

  it('stamps a dot on a card holding nothing', async () => {
    const { context: ctx } = context({
      Placement: [{ id: 'p1', node: 'c1', nodeType: 'CollectionBlock', x: 0, y: 0 }],
      CollectionBlock: [{ id: 'c1', title: 'Idea' }],
    });

    const { nodes } = await canvasSeed().seed({ canvas: 'b1', sizeBy: 'children' }, ctx);

    expect(nodes[0].data).toMatchObject({ sizeForm: 'dot', sizeWidth: 24, sizeHeight: 24 });
  });

  it('reads the count it sizes by, whether or not `counts` asks for it', async () => {
    // `sizeBy` unions its relation into the projections `counts` builds — the stamp asks for no
    // read of its own, which is what keeps a sized canvas as cheap as the unsized one.
    const asked: ExpanderQuery[] = [];
    const { context: ctx } = context({
      Placement: [{ id: 'p1', node: 'c1', nodeType: 'CollectionBlock', x: 0, y: 0 }],
      CollectionBlock: [{ id: 'c1', title: 'Idea' }],
    });
    const query = ctx.query;
    ctx.query = async (request: ExpanderQuery) => {
      asked.push(request);
      return query(request);
    };

    await canvasSeed().seed({ canvas: 'b1', sizeBy: 'children' }, ctx);

    const furniture = asked.find((q) => Array.isArray(q.entity) && q.entity.includes('Placement'));
    expect(furniture?.include).toMatchObject({
      node: { include: { $childrenCount: { from: 'children', count: true } } },
    });
  });

  it('stamps no box on a call’s stand-in — what it holds is a different claim from the record’s children', async () => {
    const { context: ctx } = context({
      Placement: [{ id: 'p1', node: 'call1', nodeType: 'CollectionBlock', x: 0, y: 0 }],
      CollectionBlock: [
        { id: 'call1', kind: 'call', title: 'Weekly sync' },
        { id: 'found1', title: 'Book the hall', extractedFrom: 'call1' },
      ],
    });

    const { nodes } = await canvasSeed().seed(
      {
        canvas: 'b1',
        contains: ['CollectionBlock'],
        origin: 'extractedFrom',
        group: { entity: 'CollectionBlock', where: { kind: 'call' } },
        sizeBy: 'children',
      },
      ctx,
    );

    const call = nodes.find((n) => n.kind === 'cluster');
    expect(call).toBeDefined();
    expect(call?.data?.sizeForm).toBeUndefined();
  });

  it('never draws a placement as a node', async () => {
    // A dot per card, saying nothing and doubling the node count.
    const { context: ctx } = context({
      Placement: [{ id: 'p1', node: 'c1', nodeType: 'CollectionBlock', x: 0, y: 0 }],
      CollectionBlock: [{ id: 'c1', title: 'Idea' }],
    });

    const { nodes } = await canvasSeed().seed({ canvas: 'b1', contains: ['CollectionBlock', 'Placement'] }, ctx);

    expect(nodes.every((n) => n.type !== 'Placement')).toBe(true);
  });

  it('draws no edges — a canvas is a surface, not a hierarchy', async () => {
    // Containment is how a canvas holds things, not what it is about. Edges would make it a
    // hub-and-spoke diagram around a parent that is not even on the canvas.
    const { context: ctx } = context({ CollectionBlock: [{ id: 'c1', title: 'Idea' }] });

    expect((await canvasSeed().seed({ canvas: 'b1' }, ctx)).edges).toEqual([]);
  });

  it('loads nothing at all until a canvas is chosen', async () => {
    // A picker whose `$local` is still empty. Loading the types wholesale would fill the canvas
    // with every card in the space, which is worse than an empty one.
    const { context: ctx, asked } = context({ CollectionBlock: [{ id: 'c1', title: 'Idea' }] });

    const result = await canvasSeed().seed({ canvas: '' }, ctx);

    expect(result.nodes).toEqual([]);
    expect(asked).toEqual([]);
  });

  it('asks for nothing but collections when no placement names anything else', async () => {
    // There is exactly one way onto a canvas that leaves no placement: a card composed straight onto
    // it. Everything else arrives placed, so its type is already named — and listing more types
    // would cost a drill-down each, on every load, looking for what cannot be there.
    const { context: ctx, asked } = context({ CollectionBlock: [{ id: 'c1', title: 'Idea' }] });

    await canvasSeed().seed({ canvas: 'b1' }, ctx);

    expect(asked).toEqual(['Placement', 'CollectionBlock']);
  });

  it('finds a placed record the canvas does not own, without it being reparented', async () => {
    // The case containment could never express: a task owned by a call, put on a canvas. Asking for
    // the canvas's children would never return it, and making it a child to fix that would move it
    // out of the call it came from.
    const { context: ctx } = context({
      Placement: [{ id: 'p1', node: 't1', nodeType: 'TaskBlock', x: 30, y: 60 }],
      // Deliberately answers no drill-down for this canvas — it is not a child of it.
      TaskBlock: [{ id: 't1', title: 'Ship the docs' }],
    });

    const { nodes } = await canvasSeed().seed({ canvas: 'b1' }, ctx);

    expect(nodes.find((n) => n.type === 'TaskBlock')?.data).toMatchObject({ x: 30, y: 60 });
  });

  it('counts a record once when it is both placed and owned', async () => {
    const { context: ctx } = context({
      Placement: [{ id: 'p1', node: 'c1', nodeType: 'CollectionBlock', x: 10, y: 20 }],
      CollectionBlock: [{ id: 'c1', title: 'Idea' }],
    });

    const { nodes } = await canvasSeed().seed({ canvas: 'b1' }, ctx);

    expect(nodes).toHaveLength(1);
    expect(nodes[0].data).toMatchObject({ x: 10, y: 20 });
  });

  it('skips a placement whose node never linked, rather than half-drawing it', async () => {
    // It names a type and points at nothing, so the record it meant is not knowable from here.
    const { context: ctx } = context({
      Placement: [{ id: 'p1', nodeType: 'CodeBlock', x: 30, y: 60 }],
      CodeBlock: [{ id: 'k1', title: 'Snippet' }],
    });

    const { nodes } = await canvasSeed().seed({ canvas: 'b1' }, ctx);

    expect(nodes.find((n) => n.type === 'CodeBlock')).toBeUndefined();
  });

  it('reads the whole canvas in two rounds and four reads, whatever it holds', async () => {
    /*
      What decides how long a canvas takes to appear is the number of *sequential* rounds: every
      read is a round trip to a peer-to-peer data layer. And what it costs while open is the number
      of reads, since each one is also a standing subscription. Five kinds of thing on a canvas used
      to be five queries deep before anything was drawn, then three rounds and up to eleven reads.

      Two is the floor. The placements bring their cards, so the records they name need no round of
      their own; only the connections genuinely wait, for the ends to be known. The key reads beside
      the placements rather than with them: sharing one read shared one bound, and a canvas with more
      cards than that bound lost its colours along with the cards past it.
    */
    const rounds: string[][] = [];
    const { context: ctx } = context(
      {
        Placement: [
          { id: 'p1', node: 'c1', nodeType: 'CollectionBlock', x: 0, y: 0 },
          { id: 'p2', node: 't1', nodeType: 'TaskBlock', x: 100, y: 0 },
          { id: 'p3', node: 'k1', nodeType: 'CodeBlock', x: 200, y: 0 },
        ],
        CollectionBlock: [{ id: 'c1', title: 'One' }],
        TaskBlock: [{ id: 't1', title: 'Two' }],
        CodeBlock: [{ id: 'k1', title: 'Three' }],
        TypeStyle: [{ id: 's1', nodeType: 'TaskBlock', color: 'warning-200' }],
        Relationship: [],
      },
      rounds,
    );

    await canvasSeed().seed({ canvas: 'b1', connections: 'Relationship', typeStyles: 'TypeStyle' }, ctx);

    // The placements with their cards; the key; the tray, asked by containment — all together; then
    // the connections, which could not be asked for until the ends were known.
    expect(rounds).toEqual([['Placement', 'TypeStyle', 'CollectionBlock'], ['Relationship']]);
  });

  it("colours a node by its type, from the canvas's own key", async () => {
    const { context: ctx } = context({
      Placement: [
        { id: 'p1', node: 't1', nodeType: 'TaskBlock', x: 0, y: 0 },
        { id: 'p2', node: 'c1', nodeType: 'CollectionBlock', x: 40, y: 0 },
      ],
      TaskBlock: [{ id: 't1', title: 'Ship it' }],
      CollectionBlock: [{ id: 'c1', title: 'A note' }],
      TypeStyle: [{ id: 's1', nodeType: 'TaskBlock', color: 'warning-200' }],
    });

    const { nodes } = await canvasSeed().seed({ canvas: 'b1', typeStyles: 'TypeStyle', contains: [] }, ctx);

    const task = nodes.find((node) => node.type === 'TaskBlock');
    const note = nodes.find((node) => node.type === 'CollectionBlock');
    expect(task?.data?.canvasTypeColor).toBe('warning-200');
    // Untouched, so the rule reading it defers and the note keeps whatever the canvas's own rules say.
    expect(note?.data).not.toHaveProperty('canvasTypeColor');
  });

  it("lets a card's own colour sit in front of its type's", async () => {
    // Two layers rather than one, because they answer different questions: "tasks are amber here" is
    // a fact about the canvas, "this one is red" is a fact about the card. Both are on the node, and
    // the style rules decide which wins.
    const { context: ctx } = context({
      Placement: [{ id: 'p1', node: 't1', nodeType: 'TaskBlock', x: 0, y: 0, color: 'danger-200' }],
      TaskBlock: [{ id: 't1', title: 'Ship it' }],
      TypeStyle: [{ id: 's1', nodeType: 'TaskBlock', color: 'warning-200' }],
    });

    const { nodes } = await canvasSeed().seed({ canvas: 'b1', typeStyles: 'TypeStyle', contains: [] }, ctx);

    expect(nodes[0].data).toMatchObject({ canvasTypeColor: 'warning-200', canvasColor: 'danger-200' });
  });

  it("carries the placement's own presentation onto the node, namespaced", async () => {
    const { context: ctx } = context({
      Placement: [
        {
          id: 'p1',
          node: 'i1',
          nodeType: 'ImageBlock',
          x: 10,
          y: 20,
          width: 320,
          height: 200,
          contentScale: 0.5,
          color: '#ffcc00',
          cardShape: 'round',
        },
      ],
      // The picture is 4000px wide. Unprefixed, that would become the card's width on any canvas
      // where nobody had chosen one — which is why these are namespaced rather than merged bare.
      ImageBlock: [{ id: 'i1', src: 'x.png', width: 4000, height: 3000 }],
    });

    const { nodes } = await canvasSeed().seed({ canvas: 'b1', contains: [] }, ctx);

    expect(nodes[0].data).toMatchObject({
      x: 10,
      y: 20,
      canvasWidth: 320,
      canvasHeight: 200,
      canvasContentScale: 0.5,
      canvasColor: '#ffcc00',
      canvasCardShape: 'round',
      width: 4000,
    });
  });

  it('reads the unset sentinel as no value, so an override can be taken away', async () => {
    /*
      An empty string cannot be *stored* — `Ad4mModel`'s update skips `''` exactly as it skips
      `undefined` — so "no colour of its own" has to be written as something. A named value the seed
      drops is the same trick `SpacePreference` uses for its two sentinels, and without it a card
      could be given a colour and never have it taken away.
    */
    const { context: ctx } = context({
      Placement: [
        { id: 'p1', node: 'c1', nodeType: 'CollectionBlock', x: 0, y: 0, color: PLACEMENT_UNSET },
        { id: 'p2', node: 'c2', nodeType: 'CollectionBlock', x: 50, y: 0, color: 'danger-100' },
      ],
      CollectionBlock: [
        { id: 'c1', title: 'One' },
        { id: 'c2', title: 'Two' },
      ],
      TypeStyle: [{ id: 's1', nodeType: 'CollectionBlock', color: 'success-100' }],
    });

    const { nodes } = await canvasSeed().seed({ canvas: 'b1', typeStyles: 'TypeStyle', contains: [] }, ctx);

    const cleared = nodes.find((node) => node.label === 'One');
    const overridden = nodes.find((node) => node.label === 'Two');
    // Cleared: nothing of its own, so the style rule defers and it takes its type's colour.
    expect(cleared?.data).not.toHaveProperty('canvasColor');
    expect(cleared?.data?.canvasTypeColor).toBe('success-100');
    expect(overridden?.data?.canvasColor).toBe('danger-100');
  });

  it("reads the sentinel as no value in the canvas's key too", async () => {
    const { context: ctx } = context({
      Placement: [{ id: 'p1', node: 'c1', nodeType: 'CollectionBlock', x: 0, y: 0 }],
      CollectionBlock: [{ id: 'c1', title: 'One' }],
      TypeStyle: [{ id: 's1', nodeType: 'CollectionBlock', color: PLACEMENT_UNSET }],
    });

    const { nodes } = await canvasSeed().seed({ canvas: 'b1', typeStyles: 'TypeStyle', contains: [] }, ctx);

    expect(nodes[0].data).not.toHaveProperty('canvasTypeColor');
  });

  it('omits presentation the placement does not carry', async () => {
    // A style rule reading an absent field defers to the rule above it, which is what lets a card
    // with no colour of its own take the one its type was given. A zero would override that.
    const { context: ctx } = context({
      Placement: [{ id: 'p1', node: 'c1', nodeType: 'CollectionBlock', x: 0, y: 0, width: 0, color: '' }],
      CollectionBlock: [{ id: 'c1', title: 'One' }],
    });

    const { nodes } = await canvasSeed().seed({ canvas: 'b1' }, ctx);

    expect(nodes[0].data).not.toHaveProperty('canvasWidth');
    expect(nodes[0].data).not.toHaveProperty('canvasColor');
  });

  it('draws a connection whose two ends are both on the canvas', async () => {
    const { context: ctx } = context({
      Placement: [
        { id: 'p1', node: 'c1', nodeType: 'CollectionBlock', x: 0, y: 0 },
        { id: 'p2', node: 'c2', nodeType: 'CollectionBlock', x: 200, y: 0 },
      ],
      CollectionBlock: [
        { id: 'c1', title: 'One' },
        { id: 'c2', title: 'Two' },
      ],
      Relationship: [
        {
          id: 'r1',
          label: 'contradicts',
          source: 'c1',
          sourceType: 'CollectionBlock',
          target: 'c2',
          targetType: 'CollectionBlock',
        },
      ],
    });

    const { edges } = await canvasSeed().seed({ canvas: 'b1', connections: 'Relationship' }, ctx);

    expect(edges).toHaveLength(1);
    expect(edges[0].label).toBe('contradicts');
    // Clicking the line has to be able to open the claim it stands for.
    expect(edges[0].reifiedAs).toContain('Relationship');
  });

  it('drops a connection whose far end is not on the canvas', async () => {
    // A canvas is a closed surface. A line to a record that is not on it would leave the canvas and
    // end nowhere, and pulling the far end in to fix that would put things on the canvas nobody
    // placed.
    const { context: ctx } = context({
      Placement: [{ id: 'p1', node: 'c1', nodeType: 'CollectionBlock', x: 0, y: 0 }],
      CollectionBlock: [{ id: 'c1', title: 'One' }],
      Relationship: [
        {
          id: 'r1',
          label: 'contradicts',
          source: 'c1',
          sourceType: 'CollectionBlock',
          target: 'elsewhere',
          targetType: 'TaskBlock',
        },
      ],
    });

    const { edges, nodes } = await canvasSeed().seed({ canvas: 'b1', connections: 'Relationship' }, ctx);

    expect(edges).toEqual([]);
    expect(nodes).toHaveLength(1);
  });

  it('drops a connection from a card to itself', async () => {
    // What an interpretation pass writes when dedup resolves both ends to one record. There is nothing
    // to draw, and a self-loop is the one shape the rest of the canvas has to treat specially.
    const { context: ctx } = context({
      Placement: [
        { id: 'p1', node: 'c1', nodeType: 'CollectionBlock', x: 0, y: 0 },
        { id: 'p2', node: 'c2', nodeType: 'CollectionBlock', x: 200, y: 0 },
      ],
      CollectionBlock: [
        { id: 'c1', title: 'One' },
        { id: 'c2', title: 'Two' },
      ],
      Relationship: [
        { id: 'r1', label: 'leads to', source: 'c1', target: 'c1' },
        { id: 'r2', label: 'depends on', source: 'c1', target: 'c2' },
      ],
    });

    const { edges } = await canvasSeed().seed({ canvas: 'b1', connections: 'Relationship' }, ctx);

    expect(edges.map((edge) => edge.label)).toEqual(['depends on']);
  });

  it('draws a connection to a card still in the tray', async () => {
    // The tray is on the canvas — it is where everything a call interprets lands — so a connection the
    // extraction drew between a placed card and one nobody has positioned yet is a line between two
    // cards somebody can see. Counting only placed cards meant it was never drawn, in freeform or tree.
    const { context: ctx } = context({
      Placement: [{ id: 'p1', node: 'c1', nodeType: 'CollectionBlock', x: 0, y: 0 }],
      CollectionBlock: [
        { id: 'c1', title: 'Placed' },
        { id: 'c2', title: 'In the tray' },
      ],
      Relationship: [
        { id: 'r1', label: 'depends on', source: 'c1', sourceType: 'CollectionBlock', target: 'c2' },
        { id: 'r2', label: 'blocks', source: 'c2', sourceType: 'CollectionBlock', target: 'c1' },
      ],
    });

    const { edges } = await canvasSeed().seed({ canvas: 'b1', connections: 'Relationship' }, ctx);

    expect(edges.map((edge) => edge.label).sort()).toEqual(['blocks', 'depends on']);
  });

  it('addresses an end by the card drawn, not the type the connection stored', async () => {
    // An interpretation pass writes whatever class name the model spelled. Trusted over the drawn card,
    // a misspelt one addressed a node that does not exist and the layout dropped the line unseen.
    const { context: ctx } = context({
      Placement: [
        { id: 'p1', node: 'c1', nodeType: 'CollectionBlock', x: 0, y: 0 },
        { id: 'p2', node: 'c2', nodeType: 'CollectionBlock', x: 200, y: 0 },
      ],
      CollectionBlock: [
        { id: 'c1', title: 'One' },
        { id: 'c2', title: 'Two' },
      ],
      Relationship: [
        { id: 'r1', label: 'contradicts', source: 'c1', sourceType: 'Collection', target: 'c2', targetType: 'Task' },
      ],
    });

    const { edges, nodes } = await canvasSeed().seed({ canvas: 'b1', connections: 'Relationship' }, ctx);

    expect(edges).toHaveLength(1);
    expect(nodes.map((node) => node.id)).toEqual(expect.arrayContaining([edges[0].source, edges[0].target]));
  });

  it('marks a connection still only suggested, and leaves off one put away', async () => {
    // An interpretation pass stages connections as well as cards, so a line answers to the same two flags:
    // drawn as the draft it is while nobody has agreed to it, and gone when suggestions are hidden.
    const { context: ctx } = context({
      Placement: [
        { id: 'p1', node: 'c1', nodeType: 'CollectionBlock', x: 0, y: 0 },
        { id: 'p2', node: 'c2', nodeType: 'CollectionBlock', x: 200, y: 0 },
      ],
      CollectionBlock: [
        { id: 'c1', title: 'One' },
        { id: 'c2', title: 'Two' },
      ],
      Relationship: [
        { id: 'r1', label: 'depends on', source: 'c1', target: 'c2' },
        { id: 'r2', label: 'blocks', source: 'c2', target: 'c1' },
      ],
    });

    const shown = await canvasSeed().seed(
      { canvas: 'b1', connections: 'Relationship', pending: ['r1'], changed: ['r2'] },
      ctx,
    );
    expect(shown.edges.find((edge) => edge.label === 'depends on')?.data).toMatchObject({ pending: true });
    expect(shown.edges.find((edge) => edge.label === 'blocks')?.data).toMatchObject({ changed: true });
    expect(shown.edges.find((edge) => edge.label === 'blocks')?.data).not.toHaveProperty('pending');

    const narrowed = await canvasSeed().seed({ canvas: 'b1', connections: 'Relationship', hidden: ['r1'] }, ctx);
    expect(narrowed.edges.map((edge) => edge.label)).toEqual(['blocks']);
  });

  it('asks for no connections when nothing is on the canvas', async () => {
    // Nothing to connect, and the query would be `source: []` — which matches nothing, so asking is
    // a round trip for a known answer.
    const { context: ctx, asked } = context({});

    await canvasSeed().seed({ canvas: 'b1', connections: 'Relationship' }, ctx);

    expect(asked).not.toContain('Relationship');
  });

  it('skips a placed type the dataset does not declare rather than querying it', async () => {
    const { context: ctx, asked } = context({
      Placement: [{ id: 'p1', node: 'g1', nodeType: 'Ghost', x: 1, y: 2 }],
    });

    await canvasSeed().seed({ canvas: 'b1' }, ctx);

    expect(asked).not.toContain('Ghost');
  });
});

/**
 * Cards that stand for a suggestion nobody has agreed to yet.
 *
 * An interpretation pass can stage a whole record rather than writing it, and a staged record is in the
 * graph: it answers this seed's query exactly as an accepted one does. So a canvas drew a card for
 * something nobody had said yes to, identical to the cards for everything they had. Only the
 * capability that staged it knows which those are, which is why this arrives as ids.
 */
describe('the canvas seed — pending records', () => {
  it('marks the named records and leaves the rest alone', async () => {
    const { context: ctx } = context({
      Placement: [{ id: 'p1', node: 'task-1', nodeType: 'TaskBlock', x: 10, y: 20 }],
      TaskBlock: [
        { id: 'task-1', title: 'Agreed' },
        { id: 'task-2', title: 'Suggested' },
      ],
    });

    const { nodes } = await canvasSeed().seed({ canvas: 'b1', contains: ['TaskBlock'], pending: ['task-2'] }, ctx);

    expect(nodes.find((n) => n.id.endsWith('task-2'))?.data?.pending).toBe(true);
    // Absent, not false: a rule matching `{ pending: true }` and one matching nothing are the two
    // states, and an explicit false is a third value a rule could accidentally match on.
    expect(nodes.find((n) => n.id.endsWith('task-1'))?.data).not.toHaveProperty('pending');
  });

  it('costs nothing when no ids are given', async () => {
    const { context: ctx } = context({
      Placement: [{ id: 'p1', node: 'task-1', nodeType: 'TaskBlock', x: 0, y: 0 }],
      TaskBlock: [{ id: 'task-1', title: 'Agreed' }],
    });

    const { nodes } = await canvasSeed().seed({ canvas: 'b1', contains: ['TaskBlock'] }, ctx);

    expect(nodes[0]?.data).not.toHaveProperty('pending');
  });
});

/**
 * A suggested change to an agreed record is told apart from a suggested record, and a reader can
 * leave suggestions off the canvas altogether.
 *
 * The two used to be one list, so an accepted task a pass merely had an opinion about was faded like
 * a draft — and a "hide suggestions" built on that list would have hidden agreed work.
 */
describe('the canvas seed — changed and hidden records', () => {
  const twoCards = {
    Placement: [
      { id: 'p1', node: 'c1', nodeType: 'CollectionBlock', x: 0, y: 0 },
      { id: 'p2', node: 'c2', nodeType: 'CollectionBlock', x: 200, y: 0 },
    ],
    CollectionBlock: [
      { id: 'c1', title: 'Agreed' },
      { id: 'c2', title: 'Suggested' },
    ],
    Relationship: [
      { id: 'r1', source: 'c1', sourceType: 'CollectionBlock', target: 'c2', targetType: 'CollectionBlock' },
    ],
  };

  it('marks a changed record apart from a pending one', async () => {
    const { context: ctx } = context(twoCards);
    const { nodes } = await canvasSeed().seed({ canvas: 'b1', pending: ['c2'], changed: ['c1'] }, ctx);

    const agreed = nodes.find((n) => n.id.endsWith('c1'));
    expect(agreed?.data?.changed).toBe(true);
    expect(agreed?.data).not.toHaveProperty('pending');
    expect(nodes.find((n) => n.id.endsWith('c2'))?.data).not.toHaveProperty('changed');
  });

  it('leaves a hidden record off, with the connections that reach it', async () => {
    const { context: ctx } = context(twoCards);
    const { nodes, edges } = await canvasSeed().seed(
      { canvas: 'b1', connections: 'Relationship', hidden: ['c2'] },
      ctx,
    );

    expect(nodes.map((n) => n.id.split(/[/:]/).pop())).toEqual(['c1']);
    expect(edges).toHaveLength(0);
  });

  it('leaves a whole type off, with the connections that reach it, and reads nothing of it', async () => {
    const mixed = {
      ...twoCards,
      Placement: [...twoCards.Placement, { id: 'p3', node: 'i1', nodeType: 'ImageBlock', x: 400, y: 0 }],
      ImageBlock: [{ id: 'i1', src: 'x.png' }],
      Relationship: [
        ...twoCards.Relationship,
        { id: 'r2', source: 'c1', sourceType: 'CollectionBlock', target: 'i1', targetType: 'ImageBlock' },
      ],
    };
    const { context: ctx } = context(mixed);
    const { nodes, edges } = await canvasSeed().seed(
      { canvas: 'b1', connections: 'Relationship', hiddenTypes: ['ImageBlock'] },
      ctx,
    );

    expect(nodes.map((n) => n.id.split(/[/:]/).pop()).sort()).toEqual(['c1', 'c2']);
    expect(edges.map((e) => e.id)).toEqual(['canvas-connection|r1']);
  });
});

/**
 * How a canvas draws its connections — which side of a card each line leaves and arrives on.
 *
 * The same shape as the type key above and quiet in the same way: a route that does not reach its
 * edge leaves the line attaching wherever the geometry decides, which looks like an anchor that was
 * never saved rather than one that was saved and never read.
 */
describe('canvas connection routes', () => {
  const twoCards = {
    Placement: [
      { id: 'p1', node: 'c1', nodeType: 'CollectionBlock', x: 0, y: 0 },
      { id: 'p2', node: 'c2', nodeType: 'CollectionBlock', x: 200, y: 0 },
    ],
    CollectionBlock: [
      { id: 'c1', title: 'One' },
      { id: 'c2', title: 'Two' },
    ],
    Relationship: [
      {
        id: 'r1',
        label: 'contradicts',
        source: 'c1',
        sourceType: 'CollectionBlock',
        target: 'c2',
        targetType: 'CollectionBlock',
      },
    ],
  };

  it('reads anchors onto the edge, under the names the router reads', async () => {
    const { context: ctx } = context({
      ...twoCards,
      EdgeRoute: [{ id: 'e1', connection: 'r1', sourceAnchor: 'n', targetAnchor: 'w' }],
    });

    const { edges } = await canvasSeed().seed({ canvas: 'b1', connections: 'Relationship', routes: 'EdgeRoute' }, ctx);

    expect(edges[0].data).toMatchObject({ sourceAnchor: 'n', targetAnchor: 'w' });
  });

  it('carries an end that was never pinned as absent rather than empty', async () => {
    // The router drops anything that is not a side, so an empty string would route identically —
    // but it would also be a value a style rule could match on, asserting a side nobody chose.
    const { context: ctx } = context({
      ...twoCards,
      EdgeRoute: [{ id: 'e1', connection: 'r1', sourceAnchor: 'e', targetAnchor: '' }],
    });

    const { edges } = await canvasSeed().seed({ canvas: 'b1', connections: 'Relationship', routes: 'EdgeRoute' }, ctx);

    expect(edges[0].data?.sourceAnchor).toBe('e');
    expect(edges[0].data).not.toHaveProperty('targetAnchor');
  });

  it('leaves a connection nobody has routed alone', async () => {
    const { context: ctx } = context({ ...twoCards, EdgeRoute: [] });

    const { edges } = await canvasSeed().seed({ canvas: 'b1', connections: 'Relationship', routes: 'EdgeRoute' }, ctx);

    expect(edges[0].data).not.toHaveProperty('sourceAnchor');
  });

  it('costs no extra round trip or read, being keyed by a record id rather than by what is on the canvas', async () => {
    /*
      What decides how long a canvas takes to appear is the number of *sequential* rounds. A route
      names its connection by id, so it can be read in round one with the placements — in the same
      read as the key — where waiting for the connections it describes would add a round to every canvas
      that has any.
    */
    const rounds: string[][] = [];
    const { context: ctx } = context(
      { ...twoCards, EdgeRoute: [{ id: 'e1', connection: 'r1', sourceAnchor: 'n' }], TypeStyle: [] },
      rounds,
    );

    await canvasSeed().seed(
      { canvas: 'b1', connections: 'Relationship', typeStyles: 'TypeStyle', routes: 'EdgeRoute' },
      ctx,
    );

    expect(rounds[0]).toEqual(['Placement', 'TypeStyle+EdgeRoute', 'CollectionBlock']);
    expect(rounds).toHaveLength(2);
  });

  it('is not drawn as a node, being bookkeeping rather than content', async () => {
    // The same trap a `Placement` is: it is parented to the canvas, so anything reading the canvas's
    // children by containment would put a dot on the canvas for every routed line.
    const { context: ctx } = context({
      ...twoCards,
      EdgeRoute: [{ id: 'e1', connection: 'r1', sourceAnchor: 'n' }],
    });

    const { nodes } = await canvasSeed().seed({ canvas: 'b1', connections: 'Relationship', routes: 'EdgeRoute' }, ctx);

    expect(nodes.map((node) => node.id).some((id) => id.includes('EdgeRoute'))).toBe(false);
  });
});

describe('canvas connection waypoints', () => {
  const twoCards = {
    Placement: [
      { id: 'p1', node: 'c1', nodeType: 'CollectionBlock', x: 0, y: 0 },
      { id: 'p2', node: 'c2', nodeType: 'CollectionBlock', x: 200, y: 0 },
    ],
    CollectionBlock: [
      { id: 'c1', title: 'One' },
      { id: 'c2', title: 'Two' },
    ],
    Relationship: [
      {
        id: 'r1',
        label: 'contradicts',
        source: 'c1',
        sourceType: 'CollectionBlock',
        target: 'c2',
        targetType: 'CollectionBlock',
      },
    ],
  };

  it('carries the stored list into the data bag as the JSON the router reads', async () => {
    // A data bag holds scalars, so the list travels in it as text.
    const points = [{ along: 0.5, across: 0.3 }];
    const { context: ctx } = context({ ...twoCards, EdgeRoute: [{ id: 'e1', connection: 'r1', points }] });

    const { edges } = await canvasSeed().seed({ canvas: 'b1', connections: 'Relationship', routes: 'EdgeRoute' }, ctx);

    expect(edges[0].data?.waypoints).toBe(JSON.stringify(points));
  });

  it('leaves a route carrying only anchors without a waypoints field', async () => {
    const { context: ctx } = context({
      ...twoCards,
      EdgeRoute: [{ id: 'e1', connection: 'r1', sourceAnchor: 'n', points: [] }],
    });

    const { edges } = await canvasSeed().seed({ canvas: 'b1', connections: 'Relationship', routes: 'EdgeRoute' }, ctx);

    expect(edges[0].data?.sourceAnchor).toBe('n');
    expect(edges[0].data).not.toHaveProperty('waypoints');
  });
});

/**
 * What the canvas asks for, and what it says when it cannot ask for everything.
 *
 * Both of these are about cost and about honesty rather than about what ends up on screen — which is
 * why neither was noticed: the canvas looked right in every case below.
 */
describe('the canvas seed’s reads', () => {
  it('asks one question once, however many times it was listed', async () => {
    /*
      `contains` is a caller's list — on the workshop's canvas it is the call's stored extraction
      targets — so a repeated entry is a thing that happens, and each repeat cost a round trip and a
      standing subscription, since the engine keys its watches on the read.
    */
    const { context: ctx, asked } = context({
      Placement: [],
      TaskBlock: [{ id: 't1', title: 'One' }],
    });

    await canvasSeed().seed({ canvas: 'b1', contains: ['TaskBlock', 'TaskBlock', 'TaskBlock'] }, ctx);

    expect(asked.filter((entity) => entity === 'TaskBlock')).toHaveLength(1);
  });

  it('still reads the tray for a type that is placed, since placed and owned are two questions', async () => {
    /*
      "The ones positioned here", through the placements, and "the ones this canvas owns", by
      containment, are different questions — the second is what finds a card nobody has placed yet.
      A type the placements already brought is still asked the second, and a card answering both is
      drawn once, where it was placed.
    */
    const { context: ctx, asked } = context({
      Placement: [{ id: 'p1', node: 't1', nodeType: 'TaskBlock', x: 30, y: 40 }],
      TaskBlock: [
        { id: 't1', title: 'Placed' },
        { id: 't2', title: 'Not yet' },
      ],
    });

    const { nodes } = await canvasSeed().seed({ canvas: 'b1', contains: ['TaskBlock'] }, ctx);

    expect(asked.filter((entity) => entity === 'TaskBlock')).toHaveLength(1);
    expect(nodes.map((n) => [n.label, n.data?.x])).toEqual([
      ['Placed', 30],
      ['Not yet', undefined],
    ]);
  });

  it('says so when there are more placed cards than it is allowed to read', async () => {
    /*
      The placements read is not like the others. Every read here is bounded, and for most of them
      hitting the bound means some cards of that kind are missing — visible, and obviously a
      truncation. This one decides which records round two asks for, so exceeding it does not drop
      the overflow cards, it makes them invisible to the rest of the load entirely. Nothing else ever
      learns they exist, and what a person sees is a canvas that silently stops.
    */
    const { context: ctx, warnings } = context({
      Placement: [
        { id: 'p1', node: 't1', nodeType: 'TaskBlock', x: 0, y: 0 },
        { id: 'p2', node: 't2', nodeType: 'TaskBlock', x: 1, y: 1 },
      ],
      TaskBlock: [
        { id: 't1', title: 'One' },
        { id: 't2', title: 'Two' },
      ],
    });

    await canvasSeed().seed({ canvas: 'b1', limit: 2 }, ctx);

    expect(warnings.some((w) => w.includes('stopped at 2 placed cards'))).toBe(true);
  });

  it('keeps the colours on a canvas holding as many cards as its bound', async () => {
    // The placements once shared a read with the key, so whichever filled the bound cut the other.
    const { context: ctx } = context({
      Placement: [
        { id: 'p1', node: 't1', nodeType: 'TaskBlock', x: 0, y: 0 },
        { id: 'p2', node: 'c1', nodeType: 'CollectionBlock', x: 1, y: 1 },
      ],
      TaskBlock: [{ id: 't1', title: 'One' }],
      CollectionBlock: [{ id: 'c1', title: 'Two' }],
      TypeStyle: [{ id: 's1', nodeType: 'TaskBlock', color: 'warning-200' }],
    });

    const { nodes } = await canvasSeed().seed(
      { canvas: 'b1', limit: 1, contains: ['CollectionBlock', 'TaskBlock'], typeStyles: 'TypeStyle' },
      ctx,
    );

    expect(nodes).toHaveLength(2);
    expect(nodes.find((n) => n.type === 'TaskBlock')?.data?.canvasTypeColor).toBe('warning-200');
  });

  it('bounds the placements by the kinds the canvas holds', async () => {
    // `limit` is per kind; three kinds on a canvas is three times the cards, whatever else is read.
    const { context: ctx } = context({
      Placement: [
        { id: 'p1', node: 't1', nodeType: 'TaskBlock', x: 0, y: 0 },
        { id: 'p2', node: 'c1', nodeType: 'CollectionBlock', x: 1, y: 1 },
        { id: 'p3', node: 'k1', nodeType: 'CodeBlock', x: 2, y: 2 },
      ],
      TaskBlock: [{ id: 't1', title: 'One' }],
      CollectionBlock: [{ id: 'c1', title: 'Two' }],
      CodeBlock: [{ id: 'k1', title: 'Three' }],
    });

    const { nodes } = await canvasSeed().seed(
      { canvas: 'b1', limit: 1, contains: ['CollectionBlock', 'TaskBlock', 'CodeBlock'] },
      ctx,
    );

    // Placed, each of them — a card the placements dropped still arrives through the tray, unplaced.
    expect(nodes).toHaveLength(3);
    expect(nodes.every((n) => typeof n.data?.x === 'number')).toBe(true);
  });

  it('reads the lines by the cards drawn, not by the cards of one kind', async () => {
    const { context: ctx, warnings } = context({
      Placement: [
        { id: 'p1', node: 't1', nodeType: 'TaskBlock', x: 0, y: 0 },
        { id: 'p2', node: 't2', nodeType: 'TaskBlock', x: 1, y: 1 },
      ],
      TaskBlock: [
        { id: 't1', title: 'One' },
        { id: 't2', title: 'Two' },
      ],
      Relationship: [
        { id: 'r1', source: 't1', sourceType: 'TaskBlock', target: 't2', targetType: 'TaskBlock' },
        { id: 'r2', source: 't2', sourceType: 'TaskBlock', target: 't1', targetType: 'TaskBlock' },
        { id: 'r3', source: 't1', sourceType: 'TaskBlock', target: 't2', targetType: 'TaskBlock' },
      ],
    });

    const { edges } = await canvasSeed().seed(
      { canvas: 'b1', limit: 2, contains: ['TaskBlock'], connections: 'Relationship' },
      ctx,
    );

    expect(edges).toHaveLength(3);
    expect(warnings.filter((w) => w.includes('connections'))).toEqual([]);
  });

  it('says when it stopped short of the cards nobody has placed', async () => {
    // The tray is where an interpretation pass's cards land, so on a busy space it is most of them.
    const { context: ctx, warnings } = context({
      CollectionBlock: [
        { id: 'c1', title: 'One' },
        { id: 'c2', title: 'Two' },
      ],
    });

    await canvasSeed().seed({ canvas: 'b1', limit: 2 }, ctx);

    expect(warnings.some((w) => w.includes('stopped at 2 cards not yet placed'))).toBe(true);
  });

  it('says nothing about a cap it did not reach', async () => {
    // A warning on every ordinary canvas would be worth nothing on the one that is truncated.
    const { context: ctx, warnings } = context({
      Placement: [{ id: 'p1', node: 't1', nodeType: 'TaskBlock', x: 0, y: 0 }],
      TaskBlock: [{ id: 't1', title: 'One' }],
    });

    await canvasSeed().seed({ canvas: 'b1', limit: 200 }, ctx);

    expect(warnings.filter((w) => w.includes('placed cards'))).toEqual([]);
  });
});

/**
 * Weighing a card by the reactions on it.
 *
 * The aggregate is arithmetic and would be dull to test if the two rules around it were not both
 * silent when wrong: a card that gained weight because somebody was offline, and a card nobody has
 * answered about sitting where the least-liked card belongs.
 */
describe('weighSignals', () => {
  const type = 'sig-like';
  const signal = (author: string, value: number, createdAt = '2026-01-01') => ({
    signalTypeId: type,
    value,
    author,
    createdAt,
  });

  it('counts how many people reacted, by default', () => {
    const data = weighSignals([signal('did:a', 1), signal('did:b', 1)], { signalTypeId: type });

    // And says what produced it, for a card's own mark to read.
    expect(data).toEqual({ weight: 2, weightCount: 2, weightType: type, weightAggregate: 'count' });
  });

  it('nets a vote out, averages a rating, and takes a median when asked', () => {
    const rows = [signal('did:a', 5), signal('did:b', 1), signal('did:c', 3)];

    expect(weighSignals(rows, { signalTypeId: type, aggregate: 'sum' }).weight).toBe(9);
    expect(weighSignals(rows, { signalTypeId: type, aggregate: 'mean' }).weight).toBe(3);
    expect(weighSignals(rows, { signalTypeId: type, aggregate: 'median' }).weight).toBe(3);
  });

  it('takes the median between the middle pair when there is an even number', () => {
    const rows = [signal('did:a', 1), signal('did:b', 2), signal('did:c', 8), signal('did:d', 10)];

    expect(weighSignals(rows, { signalTypeId: type, aggregate: 'median' }).weight).toBe(5);
  });

  it('gives one person one voice, however many records they hold', () => {
    /*
      A shared dataset is last-write-wins and writable by every member, so one agent can end up
      holding two reactions of a kind on one record — two devices, or a write either side of a
      partition. Counting both lets a card gain weight from somebody having been offline.
    */
    const rows = [signal('did:a', 1, '2026-01-01'), signal('did:a', 5, '2026-02-01'), signal('did:b', 1)];
    const data = weighSignals(rows, { signalTypeId: type, aggregate: 'sum' });

    // The newer of the two, and one voice from that author.
    expect(data).toMatchObject({ weight: 6, weightCount: 2 });
  });

  it('answers with no weight when nobody has voted or rated, and with zero when nobody has liked', () => {
    /*
      Absent, not zero, for a vote or a rating. A card nobody has answered about sorts last whichever way
      the order runs and leaves a heat rule falling through to the plain colour — where a zero would claim
      the coldest colour. A count is the exception: no likes is a score, and belongs at the cold end.
    */
    expect(weighSignals([], { signalTypeId: type, mode: 'rating' }).weight).toBeUndefined();
    expect(weighSignals([], { signalTypeId: type, mode: 'vote' }).weight).toBeUndefined();
    expect(weighSignals([], { signalTypeId: type })).toMatchObject({ weight: 0, weightCount: 0 });
    expect(weighSignals([signal('did:a', 1)], { signalTypeId: 'other', mode: 'toggle' })).toMatchObject({ weight: 0 });
  });

  it('reads a rating as its average even when its type still says count', () => {
    // The manifest's default `count` is on every type nobody set an aggregate for, whatever its mode.
    const rows = [signal('did:a', 5), signal('did:b', 1), signal('did:c', 3), signal('did:d', 3)];
    expect(weighSignals(rows, { signalTypeId: type, aggregate: 'count', mode: 'rating' })).toMatchObject({
      weight: 3,
      weightAggregate: 'mean',
    });
    expect(weighSignals(rows, { signalTypeId: type, aggregate: 'count', mode: 'vote' }).weight).toBe(12);
  });

  it('says what the reader gave, when they gave anything', () => {
    const rows = [signal('did:a', 4), signal('did:me', 2)];
    expect(weighSignals(rows, { signalTypeId: type, mode: 'rating', me: 'did:me' }).weightMine).toBe(2);
    expect(weighSignals(rows, { signalTypeId: type, mode: 'rating', me: 'did:other' }).weightMine).toBeUndefined();
  });

  it('writes a zero that is a real answer', () => {
    // A vote that netted out is not the same as a card nobody voted on.
    const data = weighSignals([signal('did:a', 1), signal('did:b', -1)], {
      signalTypeId: type,
      aggregate: 'sum',
    });

    expect(data).toMatchObject({ weight: 0, weightCount: 2 });
  });

  it('leaves out a muted author, so a weight agrees with every other reaction surface', () => {
    const data = weighSignals([signal('did:a', 1), signal('did:muted', 1)], {
      signalTypeId: type,
      excludeAuthors: ['did:muted'],
    });

    expect(data).toMatchObject({ weight: 1, weightCount: 1 });
  });

  it('ignores an unattributed reaction rather than counting it as a stranger', () => {
    // Nothing can be said about it: not whose it is, not whether it is muted, not whether it is a
    // duplicate of one already counted.
    const data = weighSignals([{ signalTypeId: type, value: 1 }, signal('did:a', 1)], { signalTypeId: type });

    expect(data).toMatchObject({ weight: 1, weightCount: 1 });
  });

  it('survives rubbish rather than taking the canvas down with it', () => {
    expect(weighSignals(undefined, { signalTypeId: type })).toEqual({});
    expect(weighSignals([null, 'nope', 7], { signalTypeId: type, mode: 'rating' }).weight).toBeUndefined();
    expect(
      weighSignals([{ ...signal('did:a', 1), value: 'many' }], { signalTypeId: type, aggregate: 'sum' }),
    ).toMatchObject({ weight: 0, weightCount: 1 });
  });

  it('weighs nothing without a type, which is what lets a picker start empty', () => {
    expect(weighSignals([signal('did:a', 1)], { signalTypeId: '' })).toEqual({});
  });
});

describe('canvas seed — weighing', () => {
  it('reads the reactions in the query it was already making, and puts the weight on the card', async () => {
    const asked: ExpanderQuery[] = [];
    const { context: ctx } = context({
      Placement: [{ id: 'p1', node: 'c1', nodeType: 'CollectionBlock', x: 0, y: 0 }],
      CollectionBlock: [
        {
          id: 'c1',
          title: 'Idea',
          signals: [
            { signalTypeId: 'sig-like', value: 1, author: 'did:a', createdAt: '2026-01-01' },
            { signalTypeId: 'sig-like', value: 1, author: 'did:b', createdAt: '2026-01-01' },
            { signalTypeId: 'sig-star', value: 5, author: 'did:a', createdAt: '2026-01-01' },
          ],
        },
      ],
    });
    const query = ctx.query;
    ctx.query = async (request: ExpanderQuery) => {
      asked.push(request);
      return query(request);
    };

    const seed = canvasSeed();
    const options = { canvas: 'b1', weigh: { signalTypeId: 'sig-like', aggregate: 'count' } };
    // Read at fetch, weighed in `derive` — the engine runs the two in that order on every load.
    const { nodes } = seed.derive!(await seed.seed(options, ctx), options);

    /*
      A projection on the reads the seed already makes — not a query per card. Both of the reads that
      bring cards carry it: the placements, for the cards positioned here, and the tray, for the ones
      this canvas owns and nobody has placed — so a card in the tray is weighed exactly like a card on
      the board.
    */
    const placed = asked.find((q) => Array.isArray(q.entity) && q.entity.includes('Placement'));
    const tray = asked.find((q) => Array.isArray(q.entity) && q.entity.includes('CollectionBlock'));
    expect(placed?.include).toMatchObject({ node: { include: { signals: true } } });
    expect(tray?.include).toMatchObject({ signals: true });
    expect(nodes[0].data).toMatchObject({ weight: 2, weightCount: 2 });
  });

  it('re-weighs voices from the answers already read, asking nothing more', async () => {
    const asked: ExpanderQuery[] = [];
    const { context: ctx } = context({
      Placement: [{ id: 'p1', node: 'c1', nodeType: 'CollectionBlock', x: 0, y: 0 }],
      CollectionBlock: [
        {
          id: 'c1',
          title: 'Idea',
          signals: [
            { signalTypeId: 'rate', value: 5, author: 'did:a', createdAt: '2026-01-01' },
            { signalTypeId: 'rate', value: 1, author: 'did:b', createdAt: '2026-01-01' },
          ],
        },
      ],
    });
    const query = ctx.query;
    ctx.query = async (request: ExpanderQuery) => {
      asked.push(request);
      return query(request);
    };
    const seed = canvasSeed();
    const weigh = { signalTypeId: 'rate', mode: 'rating' };
    const fetched = await seed.seed({ canvas: 'b1', weigh }, ctx);
    const reads = asked.length;

    expect(seed.derive!(fetched, { canvas: 'b1', weigh }).nodes[0].data).toMatchObject({ weight: 3 });
    // Only did:a heard: the average is theirs, and nothing was read to find it out.
    const onlyA = seed.derive!(fetched, { canvas: 'b1', weigh, weights: 'did:b=0' });
    expect(onlyA.nodes[0].data).toMatchObject({ weight: 5, weightCount: 1 });
    expect(asked.length).toBe(reads);
    // And the voices it was made from, for a list beside the canvas.
    expect(onlyA.summary).toMatchObject({
      type: 'rate',
      voices: [
        { author: 'did:a', cards: 1, mean: 5 },
        { author: 'did:b', cards: 1, mean: 1 },
      ],
    });
  });

  it('asks a type that declares no reactions for none, rather than losing it to a refused read', async () => {
    const asked: ExpanderQuery[] = [];
    const { context: ctx } = context({
      Placement: [
        { id: 'p1', node: 'c1', nodeType: 'CollectionBlock', x: 0, y: 0 },
        { id: 'p2', node: 's1', nodeType: 'Sighting', x: 10, y: 10 },
      ],
      CollectionBlock: [{ id: 'c1', title: 'Idea' }],
      Sighting: [{ id: 's1', name: 'Heron' }],
    });
    const query = ctx.query;
    ctx.query = async (request: ExpanderQuery) => {
      asked.push(request);
      return query(request);
    };

    const { nodes } = await canvasSeed().seed({ canvas: 'b1', weigh: { signalTypeId: 'sig-like' } }, ctx);

    expect(asked.find((q) => q.entity === 'Sighting')?.include).toBeUndefined();
    // Present, and simply unweighed — which a sort reads as "no answer" and puts last.
    const sighting = nodes.find((n) => n.type === 'Sighting');
    expect(sighting).toBeDefined();
    expect(sighting?.data?.weight).toBeUndefined();
  });

  it('asks for no reactions at all when nothing is being weighed', async () => {
    const asked: ExpanderQuery[] = [];
    const { context: ctx } = context({
      Placement: [{ id: 'p1', node: 'c1', nodeType: 'CollectionBlock', x: 0, y: 0 }],
      CollectionBlock: [{ id: 'c1', title: 'Idea' }],
    });
    const query = ctx.query;
    ctx.query = async (request: ExpanderQuery) => {
      asked.push(request);
      return query(request);
    };

    await canvasSeed().seed({ canvas: 'b1' }, ctx);

    expect(asked.find((q) => q.entity === 'CollectionBlock')?.include).toBeUndefined();
  });
});

describe('canvas seed — what a card carries for ordering', () => {
  it('lets a record\'s own timestamp reach the card, so "oldest first" has something to order by', async () => {
    /*
      `createdAt` lives on the record rather than in any model's declared properties, so the scalar
      allowlist dropped it — and a layout told to order siblings by it fell silently back to sorting by
      address, which is stable, meaningless, and indistinguishable from working.
    */
    const { context: ctx } = context({
      Placement: [{ id: 'p1', node: 'c1', nodeType: 'CollectionBlock', x: 0, y: 0 }],
      CollectionBlock: [{ id: 'c1', title: 'Idea', createdAt: '2026-03-04T10:00:00Z' }],
    });

    const { nodes } = await canvasSeed().seed({ canvas: 'b1' }, ctx);

    expect(nodes[0].data?.createdAt).toBe('2026-03-04T10:00:00Z');
  });
});

/**
 * A canvas whose members live somewhere else — a space's canvas, over everything top-level in it.
 *
 * Two things can quietly go wrong. Placements read from the members' record would mix the canvas's
 * arrangement into the space's feed, and members read from the canvas would find nothing at all,
 * since nothing is contained by a space canvas. And the list of unplaced cards beside the canvas
 * must be the canvas's own answer, or the two can disagree about what is waiting to be placed.
 */
describe('a canvas over another record’s members', () => {
  const shapes: EntityShape[] = [
    ...SHAPES.filter((shape) => shape.name !== 'TaskBlock'),
    {
      name: 'TaskBlock',
      identityProperty: 'title',
      properties: [{ name: 'title', type: 'string' }],
      relations: [{ name: 'extractedFrom', target: '', cardinality: 'one' }],
    },
  ];

  function spaceContext() {
    const asked: {
      entities: string[];
      anchor?: string | number | (string | number)[];
      via?: string;
      include?: unknown;
    }[] = [];
    const tagged = (entity: string, rows: Record<string, unknown>[]) =>
      rows.map((row) => ({ ...row, [NODE_TYPE_KEY]: entity }));
    const ctx = {
      query: async (request: ExpanderQuery) => {
        const entities = Array.isArray(request.entity) ? request.entity : [request.entity];
        asked.push({ entities, anchor: request.scope?.anchorId, via: request.scope?.via, include: request.include });
        if (entities.includes('Placement') && request.scope?.anchorId === 'canvas-1') {
          // The card comes with its placement, carrying where it came from as the relation's id.
          const card = {
            id: 't1',
            title: 'Placed',
            extractedFrom: 'call-2',
            generatedBy: 'run-2',
            author: 'did:ada',
            [NODE_TYPE_KEY]: 'TaskBlock',
          };
          return tagged('Placement', [{ id: 'p1', node: card, nodeType: 'TaskBlock', x: 5, y: 6 }]);
        }
        if (entities.includes('TaskBlock') && request.scope?.anchorId === 'root' && request.scope.via === 'children') {
          return tagged('TaskBlock', [
            { id: 't1', title: 'Placed', extractedFrom: 'call-2', generatedBy: 'run-2', author: 'did:ada' },
            { id: 't2', title: 'Loose', extractedFrom: { id: 'call-1' } },
          ]);
        }
        return [];
      },
      defaultDataset: () => 'ds',
      models: () => shapes,
      warn: () => {},
    } as ExpanderContext;
    return { asked, ctx };
  }

  const options = {
    canvas: 'canvas-1',
    members: { id: 'root', via: 'children' },
    contains: ['TaskBlock'],
    origin: 'extractedFrom',
  };

  it('reads the members from the record named, and the placements from the canvas itself', async () => {
    const { asked, ctx } = spaceContext();
    const { nodes } = await canvasSeed().seed(options, ctx);

    expect(nodes.map((n) => [n.label, n.data?.x, n.data?.origin])).toEqual([
      ['Placed', 5, 'call-2'],
      ['Loose', undefined, 'call-1'],
    ]);
    expect(asked.filter((a) => a.entities.includes('Placement')).map((a) => a.anchor)).toEqual(['canvas-1']);
    // Where each came from rides in the read the canvas makes anyway.
    expect(asked.find((a) => a.anchor === 'root')?.include).toMatchObject({ extractedFrom: { select: ['id'] } });
  });

  /*
    A card draws its source and its maker as ids, so it asks for nothing else. Asked for whole, every
    card carried its source record with that record's relation lists — a call's list of everything
    extracted from it, repeated on each of those cards: 84 KB a card where the card itself was 0.4 KB,
    growing as cards × cards per call.
  */
  it('asks for where each card came from and what made it by id alone, placed or not', async () => {
    const { asked, ctx } = spaceContext();
    await canvasSeed().seed({ ...options, madeBy: 'generatedBy' }, ctx);
    const byId = { extractedFrom: { select: ['id'] }, generatedBy: { select: ['id'] } };

    expect(asked.find((a) => a.anchor === 'root')?.include).toMatchObject(byId);
    const placements = asked.find((a) => a.entities.includes('Placement'))?.include as {
      node: { include: Record<string, unknown> };
    };
    expect(placements.node.include).toMatchObject(byId);
  });

  it('says which run made a card, placed or not, and nothing for a card a person made', async () => {
    const { ctx } = spaceContext();
    const { nodes } = await canvasSeed().seed({ ...options, madeBy: 'generatedBy' }, ctx);
    expect(nodes.map((n) => [n.label, n.data?.madeBy])).toEqual([
      ['Placed', 'run-2'],
      ['Loose', undefined],
    ]);
  });

  // What a focus dims by: who made a card, and which record it is, whatever its type declares.
  it('carries each card’s author and record id, for a style rule to match', async () => {
    const { ctx } = spaceContext();
    const { nodes } = await canvasSeed().seed(options, ctx);
    expect(nodes.map((n) => [n.label, n.data?.recordId, n.data?.author])).toEqual([
      ['Placed', 't1', 'did:ada'],
      ['Loose', 't2', undefined],
    ]);
  });

  it('says which cards are waiting to be placed, and where each came from', async () => {
    const { ctx } = spaceContext();
    const seed = canvasSeed();
    const fragment = await seed.seed(options, ctx);
    const { summary } = seed.derive!(fragment, options);

    expect(summary).toEqual({
      unplaced: [{ id: 't2', type: 'TaskBlock', label: 'Loose', origin: 'call-1', pending: false }],
    });
  });

  it('keeps only one conversation’s cards when asked, and nothing that came from nowhere', async () => {
    const { ctx } = spaceContext();
    const { nodes } = await canvasSeed().seed({ ...options, hideWhere: { 'data.origin': { not: 'call-1' } } }, ctx);

    expect(nodes.map((n) => n.label)).toEqual(['Loose']);
  });

  it('leaves off whatever the clause names, by any field a card carries', async () => {
    const { ctx } = spaceContext();
    const { nodes } = await canvasSeed().seed({ ...options, hideWhere: { 'data.author': { not: 'did:ada' } } }, ctx);

    expect(nodes.map((n) => n.label)).toEqual(['Placed']);
  });

  it('leaves off what any clause of a list names', async () => {
    const { ctx } = spaceContext();
    const { nodes } = await canvasSeed().seed(
      { ...options, hideWhere: [{ 'data.author': 'did:ada' }, { 'data.origin': 'call-1' }] },
      ctx,
    );

    // One clause matches each card, and neither matches both.
    expect(nodes).toEqual([]);
  });

  it('hides nothing for an empty clause, rather than everything it matches', async () => {
    const { ctx } = spaceContext();
    const { nodes } = await canvasSeed().seed({ ...options, hideWhere: {} }, ctx);

    expect(nodes.map((n) => n.label)).toEqual(['Placed', 'Loose']);
  });
});

/**
 * The model-relation half of `relations`: the classes' own typed edges, beside the connections.
 *
 * The rule being kept is the template's direction rule — the record that *holds* a to-one pointer
 * is the child of the record it points at — because that is what makes an interpreted call's fields
 * (`Position.about`, `DiscussionTopic.subTopicOf`) draw as the agenda they describe rather than
 * upside down.
 */
describe('canvasSeed — model relations', () => {
  const topic = (id: string) => `we-graph://entity/ds/DiscussionTopic/${id}`;
  const position = (id: string) => `we-graph://entity/ds/Position/${id}`;

  it('draws a forward to-one as parent → child: the record holding the pointer is the child', async () => {
    const { context: ctx } = context({
      Placement: [
        { id: 'p1', node: 't1', nodeType: 'DiscussionTopic', x: 0, y: 0 },
        { id: 'p2', node: 'pos1', nodeType: 'Position', x: 10, y: 0 },
      ],
      DiscussionTopic: [{ id: 't1', title: 'Roadmap' }],
      Position: [{ id: 'pos1', text: 'Ship it', about: 't1' }],
    });

    const { edges } = await canvasSeed().seed({ canvas: 'b1', relations: { children: false } }, ctx);

    const edge = edges.find((e) => e.type === 'relation');
    expect(edge).toBeDefined();
    expect(edge!.source).toBe(topic('t1'));
    expect(edge!.target).toBe(position('pos1'));
    expect(edge!.data).toMatchObject({ relation: 'Position.about', holder: 'pos1', target: 't1' });
  });

  it('draws a to-one relation between two topics as the tree the links describe', async () => {
    const { context: ctx } = context({
      Placement: [
        { id: 'p1', node: 't1', nodeType: 'DiscussionTopic', x: 0, y: 0 },
        { id: 'p2', node: 't2', nodeType: 'DiscussionTopic', x: 0, y: 40 },
      ],
      DiscussionTopic: [
        { id: 't1', title: 'Roadmap' },
        { id: 't2', title: 'Q3', subTopicOf: 't1' },
      ],
    });

    const { edges } = await canvasSeed().seed({ canvas: 'b1', relations: true }, ctx);

    const edge = edges.find((e) => e.type === 'relation');
    expect(edge).toBeDefined();
    expect([edge!.source, edge!.target]).toEqual([topic('t1'), topic('t2')]);
    expect(edge!.data?.relation).toBe('DiscussionTopic.subTopicOf');
  });

  it('draws nothing extra off — relations is a tree-mode ask, not a freeform one', async () => {
    const { context: ctx } = context({
      Placement: [
        { id: 'p1', node: 't1', nodeType: 'DiscussionTopic', x: 0, y: 0 },
        { id: 'p2', node: 'pos1', nodeType: 'Position', x: 10, y: 0 },
      ],
      DiscussionTopic: [{ id: 't1', title: 'Roadmap' }],
      Position: [{ id: 'pos1', text: 'Ship it', about: 't1' }],
    });

    const { edges } = await canvasSeed().seed({ canvas: 'b1' }, ctx);

    expect(edges.filter((e) => e.type === 'relation')).toEqual([]);
  });

  it('pulls in a child nobody placed, and then whatever points at the child', async () => {
    // The case the option exists for: the extraction wrote `about`/`subTopicOf` and no placements,
    // so the topic a person put on the canvas has to bring its whole thread with it.
    const { context: ctx } = context({
      Placement: [{ id: 'p1', node: 't1', nodeType: 'DiscussionTopic', x: 0, y: 0 }],
      DiscussionTopic: [
        { id: 't1', title: 'Roadmap' },
        { id: 't2', title: 'Q3', subTopicOf: 't1' },
      ],
      Position: [{ id: 'pos1', text: 'Ship it', about: 't2' }],
    });

    const { nodes, edges } = await canvasSeed().seed({ canvas: 'b1', relations: { children: true } }, ctx);

    expect(nodes.map((n) => n.id)).toEqual(expect.arrayContaining([topic('t1'), topic('t2'), position('pos1')]));
    // t2 is unplaced: the tree layout positions it, the seed must not invent a coordinate.
    expect(nodes.find((n) => n.id === topic('t2'))?.data?.x).toBeUndefined();
    const pairs = edges.filter((e) => e.type === 'relation').map((e) => [e.source, e.target]);
    expect(pairs).toEqual(
      expect.arrayContaining([
        [topic('t1'), topic('t2')],
        [topic('t2'), position('pos1')],
      ]),
    );
  });

  it('still pulls a card whose kind does not declare the relation `sizeBy` counts', async () => {
    /*
      The pull reads each pulled kind with the projections `sizeBy` adds — and a backend refuses a
      one-kind read that counts a relation the kind never declared, which dropped every pulled card
      of that kind. `declaredFields` is what the connection and group reads already filter by; the
      pull has to filter the same way. `Position` declares `about` but no `children`.
    */
    const { context: base } = context({
      Placement: [{ id: 'p1', node: 't1', nodeType: 'DiscussionTopic', x: 0, y: 0 }],
      DiscussionTopic: [{ id: 't1', title: 'Roadmap' }],
      Position: [{ id: 'pos1', text: 'Ship it', about: 't1' }],
    });
    const query = base.query;
    base.query = async (request: ExpanderQuery) => {
      // Refuse what the backend refuses: a count projection over an undeclared relation, on a
      // one-kind read. A read over several kinds reads each row as its own kind and never refuses.
      if (!Array.isArray(request.entity)) {
        const shape = SHAPES.find((s) => s.name === request.entity);
        for (const [key, spec] of Object.entries(request.include ?? {})) {
          const from = key.startsWith('$') ? (spec as { from?: string }).from : undefined;
          if (from && !shape?.relations.some((relation) => relation.name === from)) {
            throw new Error(`cannot count ${from}: ${request.entity} does not declare it`);
          }
        }
      }
      return query(request);
    };

    const { nodes } = await canvasSeed().seed(
      { canvas: 'b1', relations: { children: true }, sizeBy: 'children' },
      base,
    );

    expect(nodes.map((n) => n.id)).toContain(position('pos1'));
  });

  it('pulls children a parent lists, where the foreign key sits on the child', async () => {
    // A `hasMany`/`belongsTo` is found by drilling the child table (`scope`) — the parent row's
    // own field is only a cache of that and not always hydrated.
    const { context: ctx } = context({
      Placement: [{ id: 'p1', node: 'th1', nodeType: 'Thread', x: 0, y: 0 }],
      Thread: [{ id: 'th1', title: 'Weekly' }],
      Post: [{ id: 'po1', text: 'notes', __Thread_posts: 'th1' }],
    });

    const { nodes, edges } = await canvasSeed().seed({ canvas: 'b1', relations: { children: true } }, ctx);

    expect(nodes.map((n) => n.id)).toEqual(
      expect.arrayContaining(['we-graph://entity/ds/Thread/th1', 'we-graph://entity/ds/Post/po1']),
    );
    const edge = edges.find((e) => e.type === 'relation');
    expect(edge).toBeDefined();
    expect([edge!.source, edge!.target]).toEqual(['we-graph://entity/ds/Thread/th1', 'we-graph://entity/ds/Post/po1']);
    expect(edge!.data?.relation).toBe('Thread.posts');
  });

  it('terminates on a loop in the data rather than walking it forever', async () => {
    const { context: ctx } = context({
      Placement: [{ id: 'p1', node: 't1', nodeType: 'DiscussionTopic', x: 0, y: 0 }],
      DiscussionTopic: [
        { id: 't1', title: 'One', subTopicOf: 't2' },
        { id: 't2', title: 'Two', subTopicOf: 't1' },
      ],
    });

    const { nodes, edges } = await canvasSeed().seed({ canvas: 'b1', relations: { children: true } }, ctx);

    expect(nodes).toHaveLength(2);
    expect(edges.filter((e) => e.type === 'relation')).toHaveLength(2);
  });

  it('stops at the cap and says so, rather than drawing a silent half of the tree', async () => {
    const { context: ctx, warnings } = context({
      Placement: [{ id: 'p1', node: 't1', nodeType: 'DiscussionTopic', x: 0, y: 0 }],
      DiscussionTopic: [{ id: 't1', title: 'Roadmap' }],
      Position: [
        { id: 'pos1', text: 'a', about: 't1' },
        { id: 'pos2', text: 'b', about: 't1' },
        { id: 'pos3', text: 'c', about: 't1' },
      ],
    });

    const { nodes } = await canvasSeed().seed({ canvas: 'b1', relations: { children: true, max: 2 } }, ctx);

    // The placed card, and two of the three that point at it.
    expect(nodes).toHaveLength(3);
    expect(warnings.some((m) => m.includes('pulling in 2 cards'))).toBe(true);
  });

  it('pulls children in on a canvas already holding more cards than the cap', async () => {
    /*
      `max` bounds what the pull adds, not the whole canvas. Counted against the whole canvas, one
      drawing more placed cards than `max` never took a step: no child came in, and the canvas warned
      that it had stopped, every time the tree was opened.
    */
    const { context: ctx, warnings } = context({
      Placement: [
        { id: 'p1', node: 't1', nodeType: 'DiscussionTopic', x: 0, y: 0 },
        { id: 'p2', node: 't2', nodeType: 'DiscussionTopic', x: 0, y: 40 },
        { id: 'p3', node: 't3', nodeType: 'DiscussionTopic', x: 0, y: 80 },
      ],
      DiscussionTopic: [
        { id: 't1', title: 'One' },
        { id: 't2', title: 'Two' },
        { id: 't3', title: 'Three' },
      ],
      Position: [{ id: 'pos1', text: 'a', about: 't1' }],
    });

    const { nodes, edges } = await canvasSeed().seed({ canvas: 'b1', relations: { children: true, max: 2 } }, ctx);

    expect(nodes.map((n) => n.id)).toContain(position('pos1'));
    expect(edges.some((e) => e.type === 'relation' && e.target === position('pos1'))).toBe(true);
    expect(warnings.filter((m) => m.includes('pulling in'))).toEqual([]);
  });

  it('says nothing when the walk ends on its own, however large the canvas', async () => {
    const { context: ctx, warnings } = context({
      Placement: [
        { id: 'p1', node: 't1', nodeType: 'DiscussionTopic', x: 0, y: 0 },
        { id: 'p2', node: 't2', nodeType: 'DiscussionTopic', x: 0, y: 40 },
        { id: 'p3', node: 't3', nodeType: 'DiscussionTopic', x: 0, y: 80 },
      ],
      DiscussionTopic: [
        { id: 't1', title: 'One' },
        { id: 't2', title: 'Two' },
        { id: 't3', title: 'Three' },
      ],
    });

    await canvasSeed().seed({ canvas: 'b1', relations: { children: true, max: 1 } }, ctx);

    expect(warnings.filter((m) => m.includes('pulling in'))).toEqual([]);
  });

  it('always leaves the same cards standing when the cap cuts the pull short', async () => {
    /*
      `pos2` sits ahead of `pos1` in the table, so a pull that took the rows as they came would
      draw `pos2` and cap out — an order that was never a choice, and one that shifts whenever
      the reads resolve differently. Drawn in id order the survivor is `pos1` every time: an
      arbitrary rule, but the same arbitrary rule on every load.
    */
    const { context: ctx } = context({
      Placement: [{ id: 'p1', node: 't1', nodeType: 'DiscussionTopic', x: 0, y: 0 }],
      DiscussionTopic: [{ id: 't1', title: 'Roadmap' }],
      Position: [
        { id: 'pos2', text: 'b', about: 't1' },
        { id: 'pos1', text: 'a', about: 't1' },
      ],
    });

    const { nodes } = await canvasSeed().seed({ canvas: 'b1', relations: { children: true, max: 1 } }, ctx);

    expect(nodes.map((n) => n.id)).toEqual([
      'we-graph://entity/ds/DiscussionTopic/t1',
      'we-graph://entity/ds/Position/pos1',
    ]);
  });

  it('draws a relation and a connection between the same cards without confusing the two', async () => {
    const { context: ctx } = context({
      Placement: [
        { id: 'p1', node: 't1', nodeType: 'DiscussionTopic', x: 0, y: 0 },
        { id: 'p2', node: 't2', nodeType: 'DiscussionTopic', x: 0, y: 40 },
      ],
      DiscussionTopic: [
        { id: 't1', title: 'One' },
        { id: 't2', title: 'Two', subTopicOf: 't1' },
      ],
      Relationship: [{ id: 'r1', label: 'depends', source: 't1', target: 't2' }],
    });

    const { edges } = await canvasSeed().seed({ canvas: 'b1', connections: 'Relationship', relations: true }, ctx);

    expect(edges.find((e) => e.type === 'relation')?.data?.relation).toBe('DiscussionTopic.subTopicOf');
    expect(edges.find((e) => e.type === 'relates')?.reifiedAs).toContain('Relationship');
  });

  it('pulls in no record of a kind the reader put away', async () => {
    // `hiddenTypes` means the kind is never asked for — on the tray, and so here too.
    const { context: ctx } = context({
      Placement: [{ id: 'p1', node: 't1', nodeType: 'DiscussionTopic', x: 0, y: 0 }],
      DiscussionTopic: [
        { id: 't1', title: 'Roadmap' },
        { id: 't2', title: 'Q3', subTopicOf: 't1' },
      ],
      Position: [{ id: 'pos1', text: 'Ship it', about: 't1' }],
    });

    const { nodes } = await canvasSeed().seed(
      { canvas: 'b1', relations: { children: true }, hiddenTypes: ['Position'] },
      ctx,
    );

    expect(nodes.map((n) => n.id)).toContain(topic('t2'));
    expect(nodes.map((n) => n.id)).not.toContain(position('pos1'));
  });

  it('draws each forward declaration as its own link, both from parent to child', async () => {
    const shapes: EntityShape[] = [
      ...SHAPES,
      {
        name: 'Board',
        identityProperty: 'title',
        properties: [{ name: 'title', type: 'string' }],
        relations: [{ name: 'cards', target: 'Card', cardinality: 'many' }],
      },
      {
        name: 'Card',
        identityProperty: 'title',
        properties: [{ name: 'title', type: 'string' }],
        relations: [{ name: 'board', target: 'Board', cardinality: 'one' }],
      },
    ];
    const { context: base } = context({
      // The card first, so the board's own statement of the link is the one read last.
      Placement: [
        { id: 'p1', node: 'c1', nodeType: 'Card', x: 0, y: 0 },
        { id: 'p2', node: 'bd1', nodeType: 'Board', x: 0, y: 40 },
      ],
      Board: [{ id: 'bd1', title: 'Sprint', cards: ['c1'] }],
      Card: [{ id: 'c1', title: 'Fix it', board: 'bd1' }],
    });
    const ctx = { ...base, models: () => shapes } as ExpanderContext;

    const { edges } = await canvasSeed().seed({ canvas: 'b1', relations: { children: false } }, ctx);

    /*
      Two forward declarations are two links in the data — `Board.cards` and `Card.board` are written
      separately — so each is an edge of its own, both running board → card. Nothing pairs them: only a
      `belongsTo` reads another's link, and that is never followed.
    */
    const relations = edges.filter((e) => e.type === 'relation');
    expect(relations.map((e) => e.data?.relation).sort()).toEqual(['Board.cards', 'Card.board']);
    for (const edge of relations) {
      expect([edge.source, edge.target]).toEqual(['we-graph://entity/ds/Board/bd1', 'we-graph://entity/ds/Card/c1']);
    }
  });

  it('pulls in only the conversation’s own children when the canvas keeps to one', async () => {
    const { context: ctx } = context({
      Placement: [{ id: 'p1', node: 't1', nodeType: 'DiscussionTopic', x: 0, y: 0 }],
      DiscussionTopic: [
        { id: 't1', title: 'Roadmap', origin: 'call-1' },
        { id: 't2', title: 'Q3', subTopicOf: 't1', origin: 'call-1' },
      ],
      Position: [{ id: 'pos1', text: 'Elsewhere', about: 't1', origin: 'call-2' }],
    });

    const { nodes } = await canvasSeed().seed(
      {
        canvas: 'b1',
        relations: { children: true },
        origin: 'origin',
        hideWhere: { 'data.origin': { not: 'call-1' } },
      },
      ctx,
    );

    expect(nodes.map((n) => n.id)).toContain(topic('t2'));
    expect(nodes.map((n) => n.id)).not.toContain(position('pos1'));
  });

  it('follows only the space’s declared relations — never the host’s own bookkeeping', async () => {
    /*
      `Signal` and `ModelRun` are typed relations every WE card carries. Followed as if they were
      the community's structure, "any connection" hangs every reaction, model run and transcript
      line the call produced under each card — the furniture, walked as if it were the tree. A host
      marks them `bookkeeping`; the seed then follows only what the space's own DNA declares.
    */
    const shapes: EntityShape[] = [
      ...SHAPES,
      { name: 'Signal', properties: [{ name: 'value', type: 'number' }], relations: [], bookkeeping: true },
      { name: 'ModelRun', properties: [{ name: 'summary', type: 'string' }], relations: [], bookkeeping: true },
      {
        name: 'Minute',
        identityProperty: 'title',
        properties: [{ name: 'title', type: 'string' }],
        relations: [
          { name: 'signals', target: 'Signal', cardinality: 'many' },
          { name: 'generatedBy', target: 'ModelRun', cardinality: 'one' },
          { name: 'runs', target: 'ModelRun', cardinality: 'many' },
          { name: 'about', target: 'DiscussionTopic', cardinality: 'one' },
        ],
      },
    ];
    const { context: base, asked } = context({
      Placement: [
        { id: 'p1', node: 't1', nodeType: 'DiscussionTopic', x: 0, y: 0 },
        { id: 'p2', node: 'm1', nodeType: 'Minute', x: 0, y: 40 },
      ],
      DiscussionTopic: [{ id: 't1', title: 'Roadmap' }],
      Minute: [
        { id: 'm1', title: 'First call', about: 't1', signals: ['s1'], generatedBy: 'run1', runs: ['run1'] },
        { id: 'm2', title: 'Second call', about: 't1' },
      ],
      Signal: [{ id: 's1', value: 5, __Minute_signals: 'm1' }],
      ModelRun: [{ id: 'run1', summary: 'extracted', __Minute_runs: 'm1' }],
    });
    const ctx = { ...base, models: () => shapes } as ExpanderContext;

    const { nodes, edges } = await canvasSeed().seed({ canvas: 'b1', relations: { children: true } }, ctx);

    // The DNA relation is followed: m2 was never placed and still arrives under t1.
    expect(nodes.map((n) => n.id)).toContain('we-graph://entity/ds/Minute/m2');
    expect(edges.find((e) => e.type === 'relation')?.data?.relation).toBe('Minute.about');
    // The bookkeeping links are real — they are just never a spine: not drawn, and not asked for.
    expect(nodes.some((n) => n.id.includes('/Signal/') || n.id.includes('/ModelRun/'))).toBe(false);
    expect(asked).not.toContain('Signal');
    expect(asked).not.toContain('ModelRun');
  });

  it('enriches a pulled card like every other card — pending, weighed, and from somewhere', async () => {
    /*
      A card the relation pull draws used to arrive as bare `rowToNode` output: no `pending` flag
      for a suggestion still awaiting acceptance (so a drop could write its field as if it were
      settled), no counts, no weight, no type colour, no origin, no made-by. It is read with the
      same fields and stamped with the same facts as a card somebody placed.
    */
    const { context: ctx } = context({
      Placement: [{ id: 'p1', node: 't1', nodeType: 'DiscussionTopic', x: 0, y: 0 }],
      TypeStyle: [{ id: 'ts1', nodeType: 'Position', color: 'hotpink' }],
      DiscussionTopic: [{ id: 't1', title: 'Roadmap' }],
      Position: [
        {
          id: 'pos1',
          text: 'Ship it',
          about: 't1',
          extractedFrom: 'call-1',
          generatedBy: 'run-1',
          signals: [{ signalTypeId: 'rate', value: 5, author: 'did:a', createdAt: '2026-01-01' }],
          $responsesCount: 3,
        },
      ],
    });
    const seed = canvasSeed();
    const fragment = await seed.seed(
      {
        canvas: 'b1',
        relations: { children: true },
        origin: 'extractedFrom',
        madeBy: 'generatedBy',
        counts: ['responses'],
        pending: ['pos1'],
        typeStyles: 'TypeStyle',
        weigh: { signalTypeId: 'rate', mode: 'rating' },
      },
      ctx,
    );

    const pulled = fragment.nodes.find((n) => n.id === position('pos1'));
    expect(pulled?.data).toMatchObject({
      pending: true,
      origin: 'call-1',
      madeBy: 'run-1',
      canvasTypeColor: 'hotpink',
      responsesCount: 3,
      weightType: 'rate',
    });
    // Its real answers, not a 0: the votes a `derive` weighs are the ones the read brought back.
    expect(JSON.parse(pulled?.data?.weightVotes as string)).toEqual([['did:a', 5]]);
    const weighed = seed.derive!(fragment, { canvas: 'b1', weigh: { signalTypeId: 'rate', mode: 'rating' } });
    expect(weighed.nodes.find((n) => n.id === position('pos1'))?.data?.weight).toBe(5);
  });

  it('draws a list and its back-pointer once, from the list — one edge, not a two-cycle', async () => {
    /*
      `Post.comments` and `Comment.post` are the same link declared from both ends, the second
      as a `belongsTo` that never names the first — how installed SDNA arrives, `reverseOf`
      unread. Paired by the predicate they share, the back-pointer knows its forward is a
      to-many and reads as "the comment's parent": one Post → Comment edge. Unpaired it read
      the other way and both directions were drawn — the post under its own comment.
    */
    const { context: ctx } = context({
      Placement: [{ id: 'p1', node: 'post1', nodeType: 'Post', x: 0, y: 0 }],
      Post: [{ id: 'post1', text: 'Ship it' }],
      // The foreign key both reads speak: `__Post_comments` is the scope answer, `post` the
      // child's own field once the back-pointer is paired.
      Comment: [{ id: 'c1', text: 'A take', post: 'post1', __Post_comments: 'post1' }],
    });

    const { nodes, edges } = await canvasSeed().seed({ canvas: 'b1', relations: { children: true } }, ctx);

    expect(nodes.map((n) => n.id)).toContain('we-graph://entity/ds/Comment/c1');
    const between = edges.filter((e) => e.type === 'relation');
    expect(between).toHaveLength(1);
    expect(between[0].source).toBe('we-graph://entity/ds/Post/post1');
    expect(between[0].target).toBe('we-graph://entity/ds/Comment/c1');
    // Drawn from the forward declaration — the list the post holds; the back-pointer adds nothing.
    expect(between[0].data).toMatchObject({ relation: 'Post.comments', holder: 'post1', target: 'c1' });
  });

  it('draws nothing for a belongsTo no forward declaration writes', async () => {
    // `Author.posts` reads a link nothing in this space declares writing. A reverse adds no edge,
    // and with no forward to give the link, the author's posts are not pulled in under it either.
    const { context: ctx } = context({
      Placement: [{ id: 'p1', node: 'au1', nodeType: 'Author', x: 0, y: 0 }],
      Author: [{ id: 'au1', name: 'Ann', posts: ['po1'] }],
      Post: [{ id: 'po1', text: 'notes', __Author_posts: 'au1' }],
    });

    const { nodes, edges } = await canvasSeed().seed({ canvas: 'b1', relations: { children: true } }, ctx);

    expect(nodes.map((n) => n.id)).toEqual(['we-graph://entity/ds/Author/au1']);
    expect(edges.filter((e) => e.type === 'relation')).toEqual([]);
  });

  it('keeps a pulled child under "this call" only when its origin was actually read', async () => {
    /*
      `hideWhere` judges a pulled child by its `origin` — which is a *relation*, so AD4M returns it
      only when the read asks, and then as the record it points at (`{ id }`), not a plain
      field. The pull's reads never asked, so every pulled child read as from nowhere and the
      filter dropped them all. The mock here honours the include the way the backend does.
    */
    const tables: Record<string, Record<string, unknown>[]> = {
      Placement: [{ id: 'p1', node: 't1', nodeType: 'DiscussionTopic', x: 0, y: 0 }],
      DiscussionTopic: [{ id: 't1', title: 'Roadmap', extractedFrom: { id: 'call-1' } }],
      Position: [{ id: 'pos1', text: 'Ship it', about: 't1', extractedFrom: { id: 'call-1' } }],
    };
    const ctx = {
      query: async (request: ExpanderQuery) => {
        const include = request.include as Record<string, unknown> | undefined;
        const askedForOrigin =
          Boolean(include?.extractedFrom) ||
          Boolean((include?.node as { include?: Record<string, unknown> } | undefined)?.include?.extractedFrom);
        const found = answer(tables, request, 'b1');
        // A relation comes back only when the read asked for it — as a link record, not a field.
        return askedForOrigin ? found : found.map(({ extractedFrom: _dropped, ...row }) => row);
      },
      defaultDataset: () => 'ds',
      models: () => SHAPES,
      warn: () => {},
    } as ExpanderContext;

    const { nodes } = await canvasSeed().seed(
      {
        canvas: 'b1',
        relations: { children: true },
        origin: 'extractedFrom',
        hideWhere: { 'data.origin': { not: 'call-1' } },
      },
      ctx,
    );

    expect(nodes.map((n) => n.id)).toEqual(
      expect.arrayContaining(['we-graph://entity/ds/DiscussionTopic/t1', 'we-graph://entity/ds/Position/pos1']),
    );
    expect(nodes.find((n) => n.id.endsWith('/Position/pos1'))?.data?.origin).toBe('call-1');
  });
});

describe('canvasSeed — a level of the relation pull is one read per relation', () => {
  /*
    The pull used to drill one `scope` read per parent for every list it followed, and that path was
    the one no live test reached. Through the shared relation reader a level is one read per
    relation — every parent of a kind asked at once — however many parents the level holds.
  */
  it('asks every parent of a level at once, for the lists they hold and the pointers at them', async () => {
    const queries: ExpanderQuery[] = [];
    const { context: base } = context({
      Placement: [
        { id: 'p1', node: 'th1', nodeType: 'Thread', x: 0, y: 0 },
        { id: 'p2', node: 'th2', nodeType: 'Thread', x: 0, y: 40 },
        { id: 'p3', node: 't1', nodeType: 'DiscussionTopic', x: 0, y: 80 },
        { id: 'p4', node: 't2', nodeType: 'DiscussionTopic', x: 0, y: 120 },
      ],
      Thread: [
        { id: 'th1', title: 'Weekly' },
        { id: 'th2', title: 'Daily' },
      ],
      Post: [
        { id: 'po1', text: 'notes', __Thread_posts: 'th1' },
        { id: 'po2', text: 'more', __Thread_posts: 'th2' },
      ],
      DiscussionTopic: [
        { id: 't1', title: 'Roadmap' },
        { id: 't2', title: 'Q3' },
      ],
      Position: [
        { id: 'pos1', text: 'a', about: 't1' },
        { id: 'pos2', text: 'b', about: 't2' },
      ],
    });
    const ctx = {
      ...base,
      query: (request: ExpanderQuery) => {
        queries.push(request);
        return base.query(request);
      },
    } as ExpanderContext;

    const { nodes } = await canvasSeed().seed({ canvas: 'b1', relations: { children: true } }, ctx);

    expect(nodes.map((n) => n.id)).toEqual(
      expect.arrayContaining([
        'we-graph://entity/ds/Post/po1',
        'we-graph://entity/ds/Post/po2',
        'we-graph://entity/ds/Position/pos1',
        'we-graph://entity/ds/Position/pos2',
      ]),
    );
    // The two threads' posts in one read, not one drill per thread.
    expect(queries.filter((q) => q.entity === 'Thread' && q.where)).toHaveLength(1);
    expect(queries.filter((q) => q.scope?.anchor === 'Thread')).toEqual([]);
    // Both topics' positions in one inbound read, anchored at the whole level.
    const forPositions = queries.filter((q) => q.entity === 'Position' && q.scope?.direction === 'in');
    expect(forPositions).toHaveLength(1);
    expect(forPositions[0].scope?.anchorId).toEqual(expect.arrayContaining(['t1', 't2']));
  });
});

describe('a canvas that groups what each call found', () => {
  const CALL_NODE = 'we-graph://entity/ds/CollectionBlock/call1';
  const task = (id: string) => `we-graph://entity/ds/TaskBlock/${id}`;
  // What the call found: it holds each by its `extracted` link.
  const found = (id: string, title: string) => ({
    id,
    title,
    extractedFrom: 'call1',
    __CollectionBlock_extracted: 'call1',
  });
  // A placement is a child of the canvas it arranges.
  const place = (id: string, canvas: string, node: string, x: number, y: number, nodeType = 'TaskBlock') => ({
    id,
    __CollectionBlock_children: canvas,
    node,
    nodeType,
    x,
    y,
  });
  const tables = (placements: Record<string, unknown>[] = []) => ({
    Placement: placements,
    CollectionBlock: [{ id: 'call1', kind: 'call', title: 'Weekly sync' }],
    TaskBlock: [
      found('found1', 'Book the hall'),
      found('found2', 'Print the posters'),
      { id: 'typed', title: 'Said in the feed', extractedFrom: 'space' },
      { id: 'byHand', title: 'Made by hand' },
    ],
    Relationship: [
      { id: 'r1', source: 'found1', target: 'found2' },
      { id: 'r2', source: 'found2', target: 'byHand' },
    ],
  });
  const options = {
    canvas: 'b1',
    contains: ['TaskBlock'],
    origin: 'extractedFrom',
    connections: 'Relationship',
    group: { entity: 'CollectionBlock', where: { kind: 'call' } },
  };
  /** The Feed's read: a canvas whose placements are `b1`'s children and whose tray is every record. */
  const feed = (rows: Record<string, unknown[]>, more: Record<string, unknown> = {}) =>
    canvasSeed().seed({ ...options, ...more }, context(rows as never).context);
  /** The call's own canvas: the call is the canvas, and its cards are what it holds as found. */
  const callView = (rows: Record<string, unknown[]>) =>
    canvasSeed().seed(
      { ...options, group: undefined, canvas: 'call1', members: { id: 'call1', via: 'extracted' } },
      // No scoped read is answered by shortcut, so membership is what the rows say.
      context(rows as never, undefined, 'no-canvas').context,
    );
  const ids = (nodes: { id: string }[]) => nodes.map((n) => n.id).sort();

  it('draws one closed node for a call, and leaves what no call found as it was', async () => {
    const { nodes, edges } = await feed(tables());

    expect(ids(nodes)).toEqual([CALL_NODE, task('byHand'), task('typed')]);
    const call = nodes.find((n) => n.id === CALL_NODE)!;
    expect(call).toMatchObject({ kind: 'cluster', type: 'origin', label: 'Weekly sync' });
    // Its own origin, so a lens scoped to the call keeps it.
    expect(call.data?.origin).toBe('call1');
    // No line runs from an item to the rest of the canvas.
    expect(edges).toEqual([]);
  });

  it('asks the calls for no count they do not declare, rather than losing them to a refused read', async () => {
    const asked: ExpanderQuery[] = [];
    const { context: ctx } = context(tables() as never);
    const query = ctx.query;
    ctx.query = async (request: ExpanderQuery) => {
      asked.push(request);
      return query(request);
    };

    const { nodes } = await canvasSeed().seed({ ...options, counts: ['undeclared'] }, ctx);

    const callRead = asked.find((q) => q.entity === 'CollectionBlock' && Array.isArray(q.where?.id));
    expect(callRead).toBeDefined();
    expect(callRead?.include).toBeUndefined();
    expect(nodes.some((n) => n.id === CALL_NODE)).toBe(true);
  });

  it('says on the closed node what it holds, and how much of that is still suggested', async () => {
    const { nodes } = await feed(tables(), { pending: ['found2'], group: { ...options.group, icon: 'phone' } });

    expect(nodes.find((n) => n.id === CALL_NODE)?.data).toMatchObject({
      holds: 2,
      holding: 'TaskBlock TaskBlock',
      suggested: 1,
      icon: 'phone',
    });
  });

  it('changes nothing but the count on the canvas when a call finds more', async () => {
    const before = await feed(tables([place('p1', 'b1', 'byHand', 10, 20)]));
    const grown = tables([place('p1', 'b1', 'byHand', 10, 20)]);
    grown.TaskBlock.push(found('found3', 'Order the chairs'));
    const after = await feed(grown);

    const places = (nodes: typeof before.nodes) => nodes.map((n) => [n.id, n.data?.x, n.data?.y]);
    expect(places(after.nodes)).toEqual(places(before.nodes));
    expect(after.edges).toEqual(before.edges);
    expect(after.nodes.find((n) => n.id === CALL_NODE)?.data?.holds).toBe(3);
  });

  it.each([
    ['hidden by id', { hidden: ['call1'] }],
    ['of a hidden type', { hiddenTypes: ['CollectionBlock'] }],
    ['left off by a clause', { hideWhere: { 'data.origin': 'call1', kind: 'cluster' } }],
  ])('draws no node for a call that is %s, and leaves its items loose', async (_name, putAway) => {
    // With a place of its own on the canvas too: that card is the call, and goes with it.
    for (const placements of [[], [place('p1', 'b1', 'call1', 1, 2, 'CollectionBlock')]]) {
      const { nodes, edges } = await feed(tables(placements), putAway);

      expect(ids(nodes)).toEqual(['byHand', 'found1', 'found2', 'typed'].map(task));
      expect(edges.map((e) => e.id).sort()).toEqual(['canvas-connection|r1', 'canvas-connection|r2']);
    }
  });

  it('neither counts a hidden item nor draws a call whose items are all hidden', async () => {
    const one = await feed(tables(), { hidden: ['found1'] });
    expect(one.nodes.find((n) => n.id === CALL_NODE)?.data).toMatchObject({ holds: 1, holding: 'TaskBlock' });

    const all = await feed(tables(), { hidden: ['found1', 'found2'] });
    expect(ids(all.nodes)).not.toContain(CALL_NODE);
  });

  it('groups only the records both the clause and its own ids name', async () => {
    const grouped = async (id: string[]) =>
      ids((await feed(tables(), { group: { entity: 'CollectionBlock', where: { kind: 'call', id } } })).nodes);

    expect(await grouped(['another'])).toEqual(['byHand', 'found1', 'found2', 'typed'].map(task));
    expect(await grouped(['another', 'call1'])).toEqual([CALL_NODE, task('byHand'), task('typed')]);
  });

  it('finds the call both name when the read is bounded', async () => {
    const rows = tables();
    rows.CollectionBlock.unshift({ id: 'call0', kind: 'call', title: 'Found nothing here' });
    rows.TaskBlock = [found('found1', 'Book the hall')];

    const { nodes } = await feed(rows, {
      limit: 1,
      group: { entity: 'CollectionBlock', where: { kind: 'call', id: ['call0', 'call1'] } },
    });

    expect(ids(nodes)).toEqual([CALL_NODE]);
  });

  it('puts the call where its own placement says, as one node', async () => {
    const { nodes } = await feed(tables([place('p1', 'b1', 'call1', 300, 200, 'CollectionBlock')]));

    expect(nodes.filter((n) => n.id === CALL_NODE)).toHaveLength(1);
    expect(nodes.find((n) => n.id === CALL_NODE)?.data).toMatchObject({ x: 300, y: 200 });
  });

  it('keeps an item inside its call however it is placed on the canvas', async () => {
    const rows = tables([place('p2', 'b1', 'found1', 40, 50)]);

    expect(ids((await feed(rows)).nodes)).toEqual([CALL_NODE, task('byHand'), task('typed')]);
    // And the place it has there says nothing about where it stands in the call.
    expect((await callView(rows)).nodes.find((n) => n.id === task('found1'))?.data?.x).toBeUndefined();
  });

  it("reads a call's own canvas as exactly what it found and the lines between them", async () => {
    const { nodes, edges } = await callView(tables([place('p3', 'call1', 'found1', 70, 80)]));

    expect(ids(nodes)).toEqual([task('found1'), task('found2')]);
    expect(edges.map((e) => e.id)).toEqual(['canvas-connection|r1']);
    expect(nodes.find((n) => n.id === task('found1'))?.data).toMatchObject({ x: 70, y: 80 });
  });

  it('keeps the place of an item its placement read as something else', async () => {
    // AD4M can answer a suggestion's placement with the overlay written over it: none of its fields,
    // and a class this dataset has no shape for.
    const rows = {
      'ad4m://InterpretationOverlay': [{ id: 'found1' }],
      ...tables([place('p1', 'call1', 'found1', 40, 50)]),
    };

    expect((await callView(rows)).nodes.find((n) => n.id === task('found1'))).toMatchObject({
      label: 'Book the hall',
      data: { x: 40, y: 50, origin: 'call1' },
    });
  });

  it('says nothing about a read that failed because it was replaced', async () => {
    const { context: ctx } = context(tables());
    const warnings: string[] = [];
    const replaced = new AbortController();
    replaced.abort();
    const aborting: ExpanderContext = {
      ...ctx,
      query: () => Promise.reject(new DOMException('Aborted', 'AbortError')),
      warn: (message) => warnings.push(message),
    };

    await canvasSeed().seed(options, aborting, replaced.signal);
    expect(warnings).toEqual([]);

    // A read that fails while still wanted is said.
    await canvasSeed().seed(options, aborting, new AbortController().signal);
    expect(warnings.length).toBeGreaterThan(0);
  });

  it('says nothing about a relation read stopped because it was replaced', async () => {
    const { context: ctx } = context(tables());
    const warnings: string[] = [];
    const aborting: ExpanderContext = {
      ...ctx,
      query: () => Promise.reject(new DOMException('Aborted', 'AbortError')),
      warn: (message) => warnings.push(message),
    };
    const request = {
      context: aborting,
      dataset: 'ds',
      type: 'TaskBlock',
      ids: ['found1'],
      forward: [{ holder: 'TaskBlock', name: 'assignee', target: 'CollectionBlock' }],
    };
    const read = (signal: AbortSignal) =>
      readRelations({ ...request, signal } as unknown as Parameters<typeof readRelations>[0]);

    const replaced = new AbortController();
    replaced.abort();
    await read(replaced.signal);
    expect(warnings).toEqual([]);

    await read(new AbortController().signal);
    expect(warnings.length).toBeGreaterThan(0);
  });

  it('groups nothing unless asked', async () => {
    const { nodes } = await feed(tables(), { group: undefined });

    expect(ids(nodes)).toEqual(expect.arrayContaining([task('found1'), task('found2')]));
    expect(nodes.some((n) => n.kind === 'cluster')).toBe(false);
  });
});
