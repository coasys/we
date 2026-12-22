import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import { discussionSection, kindLabel } from '@we/template-kit';

import { sourceQueries } from './workCard.ts';

/**
 * A piece of work, looked into beside its board: what kind of record it is, what it is called, where it
 * stands in its flow, who is on it and what it is about, where it came from, and what people have said.
 *
 * Drawn in place of the kit's inspector for a record a flow is moving — the redesign's one view of a
 * piece of work. Every other record keeps the kit's.
 */

const CARD = 'navigation.params.card';
const CARD_TYPE = 'navigation.params.cardType';

/** The record is going through a flow, so this is the inspector to look into it with. */
export const IN_A_FLOW = `${CARD} && count(workflows.byRecord[${CARD}] ?? [])`;

/** The flow the record is in, as `workflows.byRecord` says it: the address's flow where it is one of them. */
const RUN = `(find(workflows.byRecord[${CARD}] ?? [], { workflow: navigation.params.flow }) ?? first(workflows.byRecord[${CARD}] ?? []))`;

/** A square ghost button in the lane's header. */
const headerButton = (icon: string, label: string, onClick: SchemaProp): SchemaNode => ({
  type: 'we-tooltip',
  props: { content: label },
  children: [
    {
      type: 'we-button',
      props: { size: 'sm', square: true, variant: 'ghost', label, onClick },
      children: [{ type: 'we-icon', props: { name: icon } }],
    },
  ],
});

/** The steps of the record's flow, in order. */
const STEPS = `(workflows.details[${RUN}.workflow].steps ?? [])`;

/** How far a step sits past the record's own: below 0 behind it, 0 its own, above 0 ahead. */
const PAST = `(indexOf(${STEPS}.map(s, s.name), step.name) - indexOf(${STEPS}.map(s, s.name), ${RUN}.state ?? first(${STEPS}).name))`;

/**
 * The flow's steps as a row of pills, the record's step lit: the ones behind it soft in the accent,
 * its own filled, the ones ahead plain.
 */
const steps: SchemaNode = {
  type: 'Row',
  props: { gap: 'tight', width: '100%' },
  children: [
    {
      type: '$each',
      props: { items: { $: STEPS }, as: 'step' },
      children: [
        {
          type: 'Row',
          props: {
            flex: '1',
            ax: 'center',
            py: '150',
            r: 'pill',
            bg: { $: `${PAST} == 0 ? 'accent' : ${PAST} < 0 ? 'accent-soft' : 'surface'` },
            color: { $: `${PAST} == 0 ? 'on-accent' : ${PAST} < 0 ? 'accent-text' : 'text-faint'` },
          },
          children: [
            {
              type: 'we-text',
              props: { variant: 'footnote', fontWeight: 'semibold', color: 'inherit' },
              children: [{ $: 'step.label' }],
            },
          ],
        },
      ],
    },
  ],
};

/** One line of the record's facts: a faint name, then its value. */
const fact = (name: string, value: SchemaNode): SchemaNode => ({
  type: 'Row',
  props: { gap: 'peers', ay: 'center', minHeight: '1.5rem' },
  children: [
    {
      type: 'we-text',
      props: { fontSize: '150', color: 'text-faint', width: '90px', flexShrink: '0' },
      children: [name],
    },
    value,
  ],
});

/** Who is on it: each assignee's face and name, or nobody yet. */
const owners: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: "count(local.workInvolvements.filter(i, i.kind == 'assignee'))" },
    then: {
      type: '$each',
      props: { items: { $: "local.workInvolvements.filter(i, i.kind == 'assignee')" }, as: 'holder' },
      children: [
        {
          type: 'Row',
          props: { gap: 'related', ay: 'center' },
          children: [
            {
              type: 'we-avatar',
              props: {
                size: 'xs',
                fill: 'vivid',
                image: { $: 'find(identity.profiles, { did: holder.agent }).avatar' },
                initials: { $: 'find(identity.profiles, { did: holder.agent }).name' },
                hash: { $: 'holder.agent' },
              },
            },
            {
              type: 'we-text',
              props: { fontSize: '150' },
              children: [
                { $: "holder.agent in identity.ownDids ? 'You' : find(identity.profiles, { did: holder.agent }).name" },
              ],
            },
          ],
        },
      ],
    },
    else: { type: 'we-text', props: { fontSize: '150', color: 'text-faint' }, children: ['Nobody yet'] },
  },
};

/** The call it was read out of, and the way to its transcript. */
const cameFrom: SchemaNode = {
  type: '$each',
  props: {
    items: {
      $: `filter(concat(local.workCalls ?? [], local.workFeed ?? []).filter(c, row.id in (c.extracted ?? [])), {}, 1)`,
    },
    as: 'from',
  },
  children: [
    {
      type: 'Column',
      props: {
        gap: 'tight',
        bg: 'surface',
        border: '1px solid border',
        r: 'surface',
        /* pinned: inset as the lane's body is, so its words line up with the facts above */ px: '400',
        py: '350',
      },
      children: [
        {
          type: 'Row',
          props: { gap: 'related', ay: 'center' },
          children: [
            {
              type: 'we-icon',
              props: { size: 'xs', name: { $: "from.kind == 'call' ? 'phone' : 'chat-circle-dots'" } },
            },
            {
              type: 'we-text',
              props: { fontSize: '150', fontWeight: 'semibold', flex: '1', minWidth: '0', truncate: true },
              children: [{ $: "'Came from ' + (from.kind == 'call' ? from.title : 'the Feed')" }],
            },
            {
              type: 'we-text',
              props: { variant: 'footnote', color: 'text-faint' },
              children: [
                'at ',
                {
                  type: 'we-timestamp',
                  props: { value: { $: 'row.createdAt' }, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
                },
              ],
            },
          ],
        },
        {
          type: '$if',
          props: {
            condition: { $: "from.kind == 'call'" },
            then: {
              type: 'Row',
              props: {
                gap: 'tight',
                ay: 'center',
                pt: '150',
                cursor: 'pointer',
                onClick: {
                  $invoke: 'navigation.navigate',
                  args: [{ $: "navigation.spacePath + '/call'" }, { $: '{ query: { id: from.id } }' }],
                },
              },
              children: [
                { type: 'we-icon', props: { name: 'file-text', size: 'xs' } },
                {
                  type: 'we-text',
                  props: { variant: 'footnote', fontWeight: 'semibold' },
                  children: ['Open the transcript there'],
                },
              ],
            },
          },
        },
      ],
    },
  ],
};

/** The lane: a header with the kind and the lane's own buttons, then the record. */
export function workInspector(close: SchemaProp): SchemaNode {
  return {
    type: 'Column',
    props: { width: '100%', height: '100%', minHeight: '0' },
    $queries: {
      workRec: {
        entity: { $: CARD_TYPE },
        where: { id: { $: CARD } },
        include: { about: true },
        limit: 1,
      },
      workInvolvements: { entity: 'Involvement', where: { node: { $: CARD } } },
      ...sourceQueries(),
    },
    children: [
      {
        type: 'Row',
        props: {
          height: '52px',
          flexShrink: '0',
          gap: 'tight',
          ay: 'center',
          /* pinned: the lane's body inset, so the kind lines up with the title under it */ pl: '400',
          pr: '250',
          borderBottom: '1px solid border',
        },
        children: [
          {
            type: 'we-badge',
            props: { variant: 'soft', size: 'xs', tone: 'orange' },
            children: [{ $: kindLabel(CARD_TYPE) }],
          },
          { type: 'Row', props: { flex: '1' } },
          headerButton('arrows-out-simple', 'Open the full page', {
            $invoke: 'navigation.navigate',
            args: [
              { $: `navigation.spacePath + '/record/' + ${CARD_TYPE}` },
              { $: `{ query: { id: ${CARD} }, keep: false }` },
            ],
          }),
          headerButton('x', 'Close', close),
        ],
      },
      {
        type: '$each',
        props: { items: { $: 'local.workRec' }, as: 'row' },
        children: [
          {
            type: 'Column',
            props: { flex: '1', minHeight: '0', overflowY: 'auto', p: '400', gap: '350' },
            children: [
              { type: 'we-text', props: { variant: 'heading-sm' }, children: [{ $: 'row.title' }] },
              steps,
              {
                type: 'Column',
                props: { gap: 'related' },
                children: [
                  fact('Owner', owners),
                  {
                    type: '$if',
                    props: {
                      condition: { $: 'row.about' },
                      then: fact('Topic', {
                        type: 'we-badge',
                        props: { variant: 'soft', size: 'xs', tone: 'cyan' },
                        children: [{ $: 'row.about.title' }],
                      }),
                    },
                  },
                ],
              },
              cameFrom,
              { type: 'we-text', props: { variant: 'overline' }, children: ['Comments'] },
              discussionSection({ record: 'row', fractal: "spaceSettings.currentSpace.threadMode != 'flat'" }),
            ],
          },
        ],
      },
    ],
  };
}
