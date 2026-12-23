import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import { boardCardFrame, type BoardCardState, cardFaces, type CardSelection, stateDot } from '@we/template-kit';

/**
 * Work, as the redesign draws it: a card on a flow's board, and the same work as a list.
 *
 * A card says what the work is, where it came from (the call that named it and when, or the Feed and
 * who said it), and who is on it — the faces, which are also how to change them. The frame is the
 * board's own (`boardCardFrame`), so a card fades, lights and asks as every board card does, and the
 * theme's `components['board-card']` reaches it.
 */

/**
 * What a card's source line reads: the space's calls, and its own collection (the Feed), each with the
 * records read out of it (`extracted`, whose ids come with the row). Declared by the page, once.
 */
export const sourceQueries = () => ({
  workCalls: { entity: 'CollectionBlock', where: { kind: 'call' }, order: { createdAt: 'desc' } },
  workFeed: { entity: 'CollectionBlock', where: { id: { $: 'spaceSettings.currentSpace.root' } }, limit: 1 },
});

/**
 * Where the record in scope came from: the call it was read out of and when, or the Feed and who said
 * it. Looked up among the collections that list it as read out of them, so a record of any shape says.
 */
function source(as: string): SchemaNode {
  const found = `concat(local.workCalls ?? [], local.workFeed ?? []).filter(c, ${as}.id in (c.extracted ?? []))`;
  const call = "from.kind == 'call'";
  return {
    type: '$each',
    // Bound once by a list of one, so each word below reads the answer rather than working it out again.
    props: { items: { $: `filter(${found}, {}, 1)` }, as: 'from' },
    children: [
      {
        type: 'Row',
        props: { gap: 'tight', ay: 'center', color: 'text-faint', minWidth: '0' },
        children: [
          { type: 'we-icon', props: { name: 'phone', size: 'xs' } },
          {
            type: 'we-text',
            props: { variant: 'footnote', color: 'inherit', truncate: true },
            children: [
              {
                $: `(${call}) ? from.title + ' · ' : 'Feed · ' + (find(identity.profiles, { did: ${as}.author }).name ?? '')`,
              },
              {
                type: '$if',
                props: {
                  condition: { $: call },
                  then: { type: 'we-timestamp', props: { value: { $: 'from.createdAt' }, nearDay: true } },
                },
              },
            ],
          },
        ],
      },
    ],
  };
}

/** One card of a flow's board. `entity` names the kind its faces' menu offers parts on. */
export function workCard(as: string, state: BoardCardState, entity: SchemaProp): SchemaNode {
  return {
    type: 'Column',
    props: boardCardFrame({
      as,
      gap: 'related',
      dimmed: state.dimmed,
      pending: state.pending,
      ...(state.select ? { select: state.select } : {}),
    }),
    children: [
      { type: 'we-text', props: { fontWeight: 'semibold' }, children: [{ $: `${as}.title` }] },
      source(as),
      {
        type: 'Row',
        props: { gap: 'related', ay: 'center' },
        children: [cardFaces(as, entity as { $: string }, { initials: true, nobody: 'Nobody yet' })],
      },
    ],
  };
}

export interface WorkListOptions {
  /** The flow's name, as an expression. */
  flow: string;
  /** The kind of record it moves, as an expression. */
  entity: string;
  select: CardSelection;
}

/**
 * The flow's work as a list: a group per step, in the flow's order — the step's dot, its name and how
 * many — and under each a row per record: what it is, where it came from, and who is on it. A record
 * the flow has not seen stands in its first step, as on the board. Pressing a row opens it in the
 * inspector, as pressing a card does.
 */
export function workList(opts: WorkListOptions): SchemaNode {
  const steps = `(workflows.details[${opts.flow}].steps ?? [])`;
  const stateOf = (record: string) =>
    `(find(workflows.byRecord[${record}.id] ?? [], { workflow: ${opts.flow} }).state ?? first(${steps}).name)`;
  const semantic = `step.final ? 'done' : step.name == first(${steps}).name ? 'open' : 'active'`;
  const inStep = `local.listPool.filter(r, ${stateOf('r')} == step.name)`;
  const selected = `card.id == ${opts.select.selected}`;
  return {
    type: 'Column',
    props: { flex: '1', minHeight: '0', overflowY: 'auto', px: 'gutter', py: '450', gap: 'region' },
    $queries: {
      listPool: { entity: { $: opts.entity }, order: { createdAt: 'asc' } },
      // Who is on what, for the faces and their menu — the board's own query, under the name they read.
      involvements: { entity: 'Involvement' },
    },
    children: [
      {
        type: '$each',
        props: { items: { $: steps }, as: 'step' },
        children: [
          {
            type: 'Column',
            props: { gap: 'related', width: '100%' },
            children: [
              {
                type: 'Row',
                props: { gap: 'related', ay: 'center', px: '100' },
                children: [
                  stateDot(`(${semantic})`),
                  { type: 'we-text', props: { fontWeight: 'semibold' }, children: [{ $: 'step.label' }] },
                  { type: 'we-badge', props: { variant: 'soft', size: 'xs' }, children: [{ $: `count(${inStep})` }] },
                ],
              },
              {
                type: '$if',
                props: {
                  condition: { $: `count(${inStep})` },
                  then: {
                    type: 'Column',
                    props: {
                      width: '100%',
                      bg: 'surface',
                      border: '1px solid border',
                      r: 'surface',
                      overflow: 'hidden',
                    },
                    children: [
                      {
                        type: '$each',
                        props: { items: { $: inStep }, as: 'card' },
                        children: [
                          {
                            type: 'Row',
                            props: {
                              gap: 'group',
                              ay: 'center',
                              px: '350',
                              py: '250',
                              cursor: 'pointer',
                              borderTop: { $: `card.id == first(${inStep}).id ? 'none' : '1px solid border'` },
                              bg: { $: `${selected} ? 'surface-raised' : 'transparent'` },
                              hoverProps: { bg: 'item-hover' },
                              onClick: opts.select.onSelect,
                            },
                            children: [
                              {
                                type: 'we-text',
                                props: { fontWeight: 'semibold', flex: '1', minWidth: '0', truncate: true },
                                children: [{ $: 'card.title' }],
                              },
                              { type: 'Row', props: { width: '14rem', flexShrink: '0' }, children: [source('card')] },
                              {
                                type: 'Row',
                                props: { width: '7rem', flexShrink: '0', ax: 'end' },
                                children: [
                                  cardFaces('card', { $: opts.entity }, { initials: true, nobody: 'Nobody yet' }),
                                ],
                              },
                            ],
                          },
                        ],
                      },
                    ],
                  },
                  else: {
                    type: 'we-text',
                    props: { variant: 'footnote', color: 'text-faint', px: '100' },
                    children: ['Nothing here.'],
                  },
                },
              },
            ],
          },
        ],
      },
    ],
  };
}
