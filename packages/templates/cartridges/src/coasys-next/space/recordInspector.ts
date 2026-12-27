import type { SchemaNode, SchemaProp } from '@we/schema-shared';
import {
  contentTitle,
  discussionSection,
  KIND_STYLES_QUERY,
  kindDisc,
  kindGlyph,
  kindIcon,
  kindLabel,
  openRecord,
} from '@we/template-kit';

import { sourceQueries } from './workCard.ts';

/**
 * One record, looked into: the inspector the redesign draws for every kind of record — a piece of
 * work, a topic, a decision, a note on the canvas. Its kind over the top, then what it is called and,
 * where a flow is moving it, the step it is at with the next move and the flow's steps as a track;
 * then its details, the call it came out of, what it is connected to, and what people said about it,
 * with the field to add to that held at the lane's foot.
 *
 * A part with nothing in it is left out, so a note has no track and a record no call read has no
 * "Came from". A line between two cards (a `Relationship`) is not a record people look into this way,
 * and keeps the old inspector.
 */

const CARD = 'navigation.params.card';
const CARD_TYPE = 'navigation.params.cardType';

/** The inspector draws the record the address names, unless it is a line. */
export const RECORD_INSPECTED = `${CARD} && ${CARD_TYPE} && ${CARD_TYPE} != 'Relationship'`;

/** The record, once it has arrived. */
const REC = 'first(local.riRec)';

/** A note: a card written on a canvas, stored as a collection of what it says. */
const IS_NOTE = `(${CARD_TYPE} == 'CollectionBlock' && ${REC}.kind == 'card')`;

const KIND = `(${IS_NOTE} ? 'Note' : ${kindLabel(CARD_TYPE)})`;
const KIND_ICON = `(${IS_NOTE} ? 'note-pencil' : (${kindIcon(CARD_TYPE)} ?? 'file'))`;
const KIND_COLOUR = `(${IS_NOTE} ? 'text-muted' : ${kindGlyph(CARD_TYPE)})`;

// ── Where a flow has it ─────────────────────────────────────────────────────────────────────

/** The flows moving it. */
const RUNS = `(workflows.byRecord[${CARD}] ?? [])`;
/** The flow shown: the address's, where it is one of them, else its first. */
const RUN = `(find(${RUNS}, { workflow: navigation.params.flow }) ?? first(${RUNS}))`;
const FLOW = `workflows.details[${RUN}.workflow]`;
const STEPS = `(${FLOW}.steps ?? [])`;
const STEP_NAMES = `${STEPS}.map(s, s.name)`;
/** Where its step sits among the flow's. */
const AT = `indexOf(${STEP_NAMES}, ${RUN}.state ?? first(${STEPS}).name)`;
/** Its step's state, as a colour: a finished one the success family, any other the one under way. */
const AT_FINAL = `!!find(${STEPS}, { name: ${RUN}.state }).final`;
/** The first way on from its step, as the flow names the move ("Commit"), else the step it goes to. */
const NEXT = `first(${RUN}.next ?? [])`;
const NEXT_NAME = `(find(${FLOW}.definition.transitions ?? [], { from: ${RUN}.state, to: ${NEXT}.name }).name ?? ${NEXT}.label)`;

/** Move it on in its flow to the step `to` names. */
const move = (to: string): SchemaProp => ({
  $invoke: 'workflows.move',
  args: [{ $: `${RUN}.workflow` }, { $: CARD }, { $: to }],
});

/** A faint word before a value, in the details' two columns. */
const LABEL_WIDTH = '96px';

/** A part of the record: a quiet heading where it has one, over its rows, ruled off from the part above. */
function part(title: SchemaNode['children'] | null, body: SchemaNode[], end?: SchemaNode): SchemaNode {
  return {
    type: 'Column',
    props: { gap: '250', py: '350', borderTop: '1px solid border' },
    children: [
      ...(title
        ? [
            {
              type: 'Row',
              props: { ay: 'center', minHeight: 'var(--we-size-500)', gap: '150' },
              children: [
                { type: 'Row', props: { flex: '1', ay: 'center', gap: '150' }, children: title },
                ...(end ? [end] : []),
              ],
            } as SchemaNode,
          ]
        : []),
      ...body,
    ],
  };
}

const overline = (text: string): SchemaNode => ({
  type: 'we-text',
  props: { variant: 'overline' },
  children: [text],
});

/** One line of the details: its name, then its value. */
function fact(name: string, value: SchemaNode, when?: string): SchemaNode {
  const row: SchemaNode = {
    type: 'Row',
    props: { gap: '250', ay: 'center', minHeight: 'var(--we-size-550)' },
    children: [
      {
        type: 'we-text',
        props: { fontSize: '150', color: 'text-faint', width: LABEL_WIDTH, flexShrink: '0' },
        children: [name],
      },
      { type: 'Row', props: { flex: '1', minWidth: '0', gap: 'related', ay: 'center' }, children: [value] },
    ],
  };
  return when ? { type: '$if', props: { condition: { $: when }, then: row } } : row;
}

/** A person by DID: their face and their name, "(you)" after the viewer's. */
function person(did: string): SchemaNode {
  const profile = `find(identity.profiles, { did: ${did} })`;
  return {
    type: 'Row',
    props: { gap: 'related', ay: 'center', minWidth: '0' },
    children: [
      {
        type: 'we-avatar',
        props: {
          size: 'xs',
          fill: 'vivid',
          image: { $: `${profile}.avatar` },
          initials: { $: `${profile}.firstName ?? ${profile}.name` },
          hash: { $: did },
        },
      },
      {
        type: 'we-text',
        props: { fontSize: '150', truncate: true },
        children: [{ $: `${profile}.firstName ?? ${profile}.name ?? 'Someone'` }],
      },
      {
        type: '$if',
        props: {
          condition: { $: `${did} in identity.ownDids` },
          then: { type: 'we-text', props: { fontSize: '150', color: 'text-faint' }, children: ['(you)'] },
        },
      },
    ],
  };
}

// ── The head ────────────────────────────────────────────────────────────────────────────────

/** The lane's header: the kind, in its colour, and the lane's own buttons. */
function header(close: SchemaProp): SchemaNode {
  const button = (icon: string, label: string, onClick: SchemaProp): SchemaNode => ({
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
  return {
    type: 'Row',
    props: {
      height: 'var(--we-size-1300, 52px)',
      flexShrink: '0',
      gap: 'tight',
      ay: 'center',
      pl: '450',
      pr: '250',
      borderBottom: '1px solid border',
    },
    children: [
      {
        type: 'Row',
        props: { gap: 'related', ay: 'center', flex: '1', minWidth: '0' },
        children: [
          { type: 'we-icon', props: { name: { $: KIND_ICON }, size: 'sm', color: { $: KIND_COLOUR } } },
          { type: 'we-text', props: { variant: 'overline', color: { $: KIND_COLOUR } }, children: [{ $: KIND }] },
        ],
      },
      button('arrows-out-simple', 'Open the full page', {
        $invoke: 'navigation.navigate',
        args: [
          { $: `navigation.spacePath + '/record/' + ${CARD_TYPE}` },
          { $: `{ query: { id: ${CARD} }, keep: false }` },
        ],
      }),
      {
        type: 'we-popover',
        props: { placement: 'bottom-end' },
        children: [
          {
            type: 'we-button',
            slot: 'trigger',
            props: { size: 'sm', square: true, variant: 'ghost', label: 'More' },
            children: [{ type: 'we-icon', props: { name: 'dots-three' } }],
          },
          {
            type: 'we-menu',
            slot: 'content',
            children: [
              {
                type: 'we-menu-item',
                props: {
                  dismiss: true,
                  onSelect: [
                    { $invoke: 'record.delete', args: [{ $: CARD_TYPE }, { $: CARD }] },
                    ...(Array.isArray(close) ? close : [close]),
                  ],
                },
                children: [{ type: 'we-icon', slot: 'start', props: { name: 'trash', size: 'sm' } }, 'Delete'],
              },
            ],
          },
        ],
      },
      button('x', 'Close', close),
    ],
  };
}

/** Its step, as a pill that opens the ways on from it. */
const statePill: SchemaNode = {
  type: 'we-popover',
  props: { placement: 'bottom-start' },
  children: [
    {
      type: 'we-button',
      slot: 'trigger',
      props: { variant: 'bare', label: { $: `'At ' + ${RUN}.stateLabel + ': move it on'` } },
      children: [
        {
          type: 'Row',
          props: {
            gap: '150',
            ay: 'center',
            height: 'var(--we-size-550)',
            pl: '250',
            pr: '250',
            r: 'pill',
            bg: { $: `${AT_FINAL} ? 'success-soft' : 'orange-soft'` },
            color: { $: `${AT_FINAL} ? 'success' : 'orange-text'` },
          },
          children: [
            {
              type: 'Row',
              props: {
                width: '7px',
                height: '7px',
                r: 'full',
                flexShrink: '0',
                border: '1.5px solid currentColor',
                bg: { $: `${AT_FINAL} ? 'currentColor' : 'transparent'` },
              },
            },
            {
              type: 'we-text',
              props: { fontSize: '150', fontWeight: 'bold', color: 'inherit' },
              children: [{ $: `${RUN}.stateLabel` }],
            },
            { type: 'we-icon', props: { name: 'caret-down', size: 'xs' } },
          ],
        },
      ],
    },
    {
      type: 'we-menu',
      slot: 'content',
      children: [
        {
          type: '$each',
          props: { items: { $: `${RUN}.next ?? []` }, as: 'way' },
          children: [
            {
              type: 'we-menu-item',
              props: { dismiss: true, onSelect: move('way.name') },
              children: [
                { type: 'we-icon', slot: 'start', props: { name: 'arrow-right', size: 'sm' } },
                { $: 'way.label' },
              ],
            },
          ],
        },
        {
          type: '$if',
          props: {
            condition: { $: `!count(${RUN}.next ?? [])` },
            then: {
              type: 'we-text',
              props: { variant: 'footnote', color: 'text-muted', p: 'item' },
              children: ['Nowhere to go from here.'],
            },
          },
        },
      ],
    },
  ],
};

/** The flow's steps as a track: the ones behind it filled, its own marked, the ones ahead open. */
const track: SchemaNode = {
  type: 'Row',
  props: { width: '100%', mt: '100', ay: 'start' },
  children: [
    {
      type: '$each',
      props: { items: { $: STEPS }, as: 'step' },
      children: [
        {
          type: 'Column',
          props: { flex: '1', minWidth: '0', gap: '150', pr: '150', position: 'relative' },
          children: [
            // The line on to the next step, behind the dot; none after the last.
            {
              type: '$if',
              props: {
                condition: { $: `indexOf(${STEP_NAMES}, step.name) < count(${STEPS}) - 1` },
                then: {
                  type: 'Row',
                  props: {
                    position: 'absolute',
                    left: '0',
                    right: '0',
                    top: '4px',
                    height: '2px',
                    bg: { $: `indexOf(${STEP_NAMES}, step.name) < ${AT} ? 'accent' : 'border'` },
                  },
                },
              },
            },
            {
              type: 'Row',
              props: {
                position: 'relative',
                width: '10px',
                height: '10px',
                r: 'full',
                border: {
                  $: `'2px solid ' + (indexOf(${STEP_NAMES}, step.name) < ${AT} ? 'accent' : (indexOf(${STEP_NAMES}, step.name) == ${AT} ? (${AT_FINAL} ? 'success' : 'orange') : 'border-strong'))`,
                },
                bg: {
                  $: `indexOf(${STEP_NAMES}, step.name) < ${AT} ? 'accent' : (indexOf(${STEP_NAMES}, step.name) == ${AT} ? (${AT_FINAL} ? 'success' : 'orange') : 'page')`,
                },
                ring: {
                  $: `indexOf(${STEP_NAMES}, step.name) == ${AT} ? '0 0 0 3px ' + (${AT_FINAL} ? 'success-soft' : 'orange-soft') : 'none'`,
                },
              },
            },
            {
              type: 'we-text',
              props: {
                fontSize: '50',
                lineHeight: '1.25',
                color: { $: `indexOf(${STEP_NAMES}, step.name) == ${AT} ? 'text' : 'text-faint'` },
                fontWeight: { $: `indexOf(${STEP_NAMES}, step.name) == ${AT} ? 'semibold' : 'normal'` },
              },
              children: [{ $: 'step.label' }],
            },
          ],
        },
      ],
    },
  ],
};

/** What it is called — or, for a note, what it says — then where a flow has it. */
const head: SchemaNode = {
  type: 'Column',
  props: { gap: 'peers', pt: '400', pb: '400' },
  children: [
    {
      type: '$if',
      props: {
        condition: { $: IS_NOTE },
        then: {
          type: 'we-text',
          props: { fontSize: '400', lineHeight: '1.45' },
          children: [{ $: 'row.textContent' }],
        },
        else: {
          type: 'we-text',
          props: { variant: 'heading', fontSize: '600', lineHeight: '1.2' },
          children: [{ $: contentTitle('row') }],
        },
      },
    },
    {
      type: '$if',
      props: {
        condition: { $: `count(${RUNS}) > 0` },
        then: {
          type: 'Column',
          props: { gap: 'peers' },
          children: [
            {
              type: 'Row',
              props: { gap: 'related', ay: 'center' },
              children: [
                statePill,
                {
                  type: 'we-text',
                  props: { fontSize: '150', color: 'text-faint', truncate: true },
                  children: [{ $: `'in ' + (${FLOW}.label ?? ${RUN}.label)` }],
                },
                { type: 'Row', props: { flex: '1' } },
                {
                  type: '$if',
                  props: {
                    condition: { $: NEXT },
                    then: {
                      type: 'we-button',
                      props: { size: 'sm', variant: 'outline', onClick: move(`${NEXT}.name`) },
                      children: [{ $: NEXT_NAME }, { type: 'we-icon', props: { name: 'arrow-right' } }],
                    },
                  },
                },
              ],
            },
            track,
          ],
        },
      },
    },
  ],
};

// ── The details ─────────────────────────────────────────────────────────────────────────────

/** Who does it: the parts held as assignee. */
const ASSIGNEES = "(local.riInvolvements ?? []).filter(i, i.kind == 'assignee')";

/** A relation of one record it names, by field: its kind's glyph and what it is called. */
const RELATED = `(recordTypes.displays[${CARD_TYPE}].fields ?? []).filter(f, f.kind == 'relation' && !f.many && f.target && row[f.name])`;

const details: SchemaNode = part(
  [overline('Details')],
  [
    fact(
      'Assigned to',
      {
        type: 'Column',
        props: { gap: '150' },
        children: [
          { type: '$each', props: { items: { $: ASSIGNEES }, as: 'holder' }, children: [person('holder.agent')] },
        ],
      },
      `count(${ASSIGNEES}) > 0`,
    ),
    fact(
      'Due',
      {
        type: 'Row',
        props: { gap: 'related', ay: 'center' },
        children: [
          {
            type: 'we-timestamp',
            props: { value: { $: 'row.dueDate' }, weekday: 'short', day: 'numeric', month: 'short', fontSize: '150' },
          },
          {
            type: 'we-badge',
            props: { variant: 'soft', size: 'xs', tone: 'orange' },
            children: [
              { type: 'we-icon', props: { name: 'clock', size: 'xs' } },
              { type: 'we-timestamp', props: { value: { $: 'row.dueDate' }, relative: true, color: 'inherit' } },
            ],
          },
        ],
      },
      'row.dueDate',
    ),
    // Each record it names, by the field's own name ("Topic").
    {
      type: '$each',
      props: { items: { $: RELATED }, as: 'field' },
      children: [
        {
          type: 'Column',
          $queries: {
            riRelated: {
              entity: { $: 'field.target' },
              where: { id: { $: 'row[field.name].id ?? row[field.name]' } },
              limit: 1,
            },
          },
          children: [
            {
              type: '$each',
              props: { items: { $: 'local.riRelated' }, as: 'other' },
              children: [
                {
                  type: 'Row',
                  props: { gap: '250', ay: 'center', minHeight: 'var(--we-size-550)' },
                  children: [
                    {
                      type: 'we-text',
                      props: { fontSize: '150', color: 'text-faint', width: LABEL_WIDTH, flexShrink: '0' },
                      children: [{ $: 'recordTypes.displays[field.target].label ?? field.label ?? field.name' }],
                    },
                    {
                      type: 'Row',
                      props: {
                        gap: '150',
                        ay: 'center',
                        minWidth: '0',
                        height: 'var(--we-size-550)',
                        px: '250',
                        r: 'pill',
                        cursor: 'pointer',
                        bg: { $: kindDisc('field.target') },
                        onClick: openRecord('other.id', { $: 'field.target' }),
                      },
                      children: [
                        {
                          type: 'we-icon',
                          props: {
                            name: { $: `${kindIcon('field.target')} ?? 'file'` },
                            size: 'xs',
                            color: { $: kindGlyph('field.target') },
                          },
                        },
                        {
                          type: 'we-text',
                          props: {
                            fontSize: '100',
                            fontWeight: 'semibold',
                            truncate: true,
                            color: { $: kindGlyph('field.target') },
                          },
                          children: [{ $: contentTitle('other') }],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    // What is not anybody's work says who wrote it and when.
    fact('Written by', person('row.author'), `count(${RUNS}) == 0 && row.author`),
    fact(
      'When',
      {
        type: 'we-timestamp',
        props: { value: { $: 'row.createdAt' }, glance: true, fontSize: '150' },
      },
      `count(${RUNS}) == 0 && row.createdAt`,
    ),
    fact(
      'Placed on',
      {
        type: 'Row',
        props: { gap: 'related', ay: 'center', flex: '1' },
        children: [
          { type: 'we-icon', props: { name: 'graph', size: 'sm' } },
          { type: 'we-text', props: { fontSize: '150', flex: '1' }, children: ['Space canvas'] },
          {
            type: 'we-button',
            props: {
              size: 'xs',
              variant: 'ghost',
              color: 'accent-text',
              onClick: {
                $invoke: 'navigation.navigate',
                args: [
                  { $: "navigation.spacePath + '/canvas'" },
                  { $: `{ query: { card: ${CARD}, cardType: ${CARD_TYPE} } }` },
                ],
              },
            },
            children: [{ type: 'we-icon', props: { name: 'eye' } }, 'Show'],
          },
        ],
      },
      `count(${RUNS}) == 0 && count(local.riPlaced) > 0`,
    ),
  ],
);

// ── Where it came from ──────────────────────────────────────────────────────────────────────

/** The call (or the Feed) it was read out of. */
const FROM =
  'filter(concat(local.workCalls ?? [], local.workFeed ?? []).filter(c, row.id in (c.extracted ?? [])), {}, 1)';

const cameFrom: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: `count(${FROM}) > 0` },
    then: {
      type: '$each',
      props: { items: { $: FROM }, as: 'from' },
      children: [
        part(
          [overline('Came from')],
          [
            {
              type: 'Row',
              props: { gap: '150', ay: 'center', minWidth: '0' },
              children: [
                {
                  type: 'we-icon',
                  props: {
                    size: 'sm',
                    color: 'success',
                    name: { $: "from.kind == 'call' ? 'phone' : 'chat-circle-dots'" },
                  },
                },
                {
                  type: 'we-text',
                  props: { fontSize: '150', fontWeight: 'semibold', truncate: true },
                  children: [{ $: "from.kind == 'call' ? (from.title ?? 'A call') : 'The Feed'" }],
                },
                {
                  type: 'we-text',
                  props: { fontSize: '150', color: 'text-faint', flexShrink: '0' },
                  children: [
                    '· ',
                    {
                      type: 'we-timestamp',
                      props: { value: { $: 'from.createdAt ?? row.createdAt' }, glance: true, color: 'inherit' },
                    },
                  ],
                },
                { type: 'Row', props: { flex: '1' } },
                {
                  type: '$if',
                  props: {
                    condition: { $: "from.kind == 'call'" },
                    then: {
                      type: 'we-button',
                      props: {
                        size: 'xs',
                        variant: 'ghost',
                        color: 'accent-text',
                        onClick: {
                          $invoke: 'navigation.navigate',
                          args: [{ $: "navigation.spacePath + '/call'" }, { $: '{ query: { id: from.id } }' }],
                        },
                      },
                      children: [{ type: 'we-icon', props: { name: 'file-text' } }, 'In the transcript'],
                    },
                  },
                },
              ],
            },
          ],
        ),
      ],
    },
  },
};

// ── What it is connected to ─────────────────────────────────────────────────────────────────

/**
 * Its connections, from its side: the other end, its type and the verb as read from here ("Leads to",
 * or for a line coming in, the kind's inverse name, "Led to by").
 */
const LINKS = [
  'local.riLinks',
  `.map(link, { link: link, out: (link.source.id ?? link.source) == ${CARD} })`,
  '.map(c, { link: c.link, out: c.out, other: c.out ? c.link.target : c.link.source, stored: c.out ? c.link.targetType : c.link.sourceType, kind: find(local.riKinds, { id: c.link.relationshipTypeId }) })',
  '.map(c, { out: c.out, other: c.other, type: c.stored ? c.stored : c.other.__subjectClass, verb: c.out ? (c.kind.name ? c.kind.name : c.link.label) : (c.kind.inverseName ? c.kind.inverseName : (c.kind.name ? c.kind.name : c.link.label)) })',
].join('');

const connection: SchemaNode = {
  type: 'Row',
  props: { gap: '250', ay: 'center' },
  children: [
    {
      type: 'we-text',
      props: { fontSize: '150', color: 'text-faint', width: '84px', flexShrink: '0', truncate: true },
      children: [{ $: "c.verb ?? ''" }],
    },
    {
      type: 'Row',
      props: {
        flex: '1',
        minWidth: '0',
        gap: 'related',
        ay: 'center',
        height: 'var(--we-size-750, 30px)',
        px: '250',
        r: 'input',
        bg: 'surface',
        border: '1px solid border',
        cursor: 'pointer',
        hoverProps: { borderColor: 'border-hover' },
        onClick: openRecord('c.other.id ?? c.other', { $: 'c.type' }),
      },
      children: [
        {
          type: 'we-icon',
          props: {
            size: 'sm',
            name: { $: `c.type == 'CollectionBlock' ? 'note-pencil' : (${kindIcon('c.type')} ?? 'file')` },
            color: { $: kindGlyph('c.type') },
          },
        },
        {
          type: 'we-text',
          props: { fontSize: '150', flex: '1', minWidth: '0', truncate: true },
          children: [{ $: `c.other.textContent && !c.other.title ? c.other.textContent : ${contentTitle('c.other')}` }],
        },
        {
          type: 'we-text',
          props: { fontSize: '100', color: 'text-faint', flexShrink: '0' },
          children: [{ $: kindLabel('c.type') }],
        },
      ],
    },
  ],
};

const connections: SchemaNode = {
  type: '$if',
  props: {
    condition: { $: 'count(local.riLinks ?? []) > 0' },
    then: part(
      [overline('Connections')],
      [{ type: '$each', props: { items: { $: LINKS }, as: 'c' }, children: [connection] }],
    ),
  },
};

// ── The lane ────────────────────────────────────────────────────────────────────────────────

/** The inspector's lane for the record the address names. */
export function recordInspector(close: SchemaProp): SchemaNode {
  return {
    type: 'Column',
    props: { width: '100%', height: '100%', minHeight: '0' },
    $queries: {
      riRec: {
        entity: { $: CARD_TYPE },
        where: { id: { $: CARD } },
        include: { $replies: { from: 'responses', count: true } },
        limit: 1,
        when: { $: CARD },
      },
      riInvolvements: { entity: 'Involvement', where: { node: { $: CARD } }, when: { $: CARD } },
      riKinds: { entity: 'RelationshipType', order: { name: 'asc' } },
      riLinks: {
        entity: 'Relationship',
        where: { OR: [{ source: { $: CARD } }, { target: { $: CARD } }] },
        include: { source: true, target: true },
        order: { createdAt: 'asc' },
        limit: 50,
        when: { $: CARD },
      },
      riPlaced: { entity: 'Placement', where: { node: { $: CARD } }, limit: 1, when: { $: CARD } },
      typeStyles: KIND_STYLES_QUERY,
      ...sourceQueries(),
    },
    children: [
      header(close),
      {
        type: '$each',
        props: { items: { $: 'local.riRec' }, as: 'row' },
        children: [
          discussionSection({
            record: 'row',
            recordEntity: { $: CARD_TYPE },
            fractal: "spaceSettings.currentSpace.threadMode != 'flat'",
            pinned: {
              inset: '450',
              placeholder: 'Comment…',
              lead: [
                head,
                details,
                cameFrom,
                connections,
                {
                  type: 'Row',
                  props: { gap: '150', ay: 'center', pt: '350', borderTop: '1px solid border' },
                  children: [
                    overline('Comments'),
                    {
                      type: '$if',
                      props: {
                        condition: { $: 'row.$replies > 0' },
                        then: {
                          type: 'we-badge',
                          props: { size: 'xs', variant: 'soft' },
                          children: [{ $: 'row.$replies' }],
                        },
                      },
                    },
                  ],
                },
              ],
            },
          }),
        ],
      },
    ],
  };
}
