import type { SchemaNode, SchemaProp } from '@we/schema-shared';

import { RECORD_TYPES_WORD, RECORDS_WORD } from './brand.ts';

/**
 * Narrow what extraction suggested to the shapes a person is looking at.
 *
 * A long call stages a few hundred records, and nobody means to accept them all: goals first, then
 * the questions. This puts away the *unaccepted* records of the shapes switched off, and nothing
 * else — an accepted record always shows, and so does an agreed record carrying a suggested change.
 *
 * The choice is the address's (`hideShapes`, a comma-separated list of shape names), the way
 * `suggestions=hide` is. A canvas is reached by a fresh address, so the choice is per canvas by
 * construction, and a link carries it. Shapes are named rather than numbered, so a link means the
 * same thing to whoever opens it.
 *
 * Whether a record is still a suggestion is the canvas seed's `pending` mark (`data.pending`), so the
 * rule is a clause over the card as it is drawn — the same match the canvas's style rules use.
 */
export const SHAPES_PARAM = 'hideShapes';

/** The shapes switched off, as expression source for a list of names. Empty when nothing is. */
export const HIDDEN_SHAPES = `split(navigation.params.${SHAPES_PARAM} ?? '', ',')`;

/** A match clause as expression source, so the places a canvas always leaves off can sit beside the shape rule. */
function clauseSource(clause: Record<string, unknown>): string {
  const entries = Object.entries(clause).map(([key, value]) => `'${key}': '${String(value).replace(/'/g, "\\'")}'`);
  return `{ ${entries.join(', ')} }`;
}

/**
 * A canvas seed's `hideWhere`: `always` (clauses the canvas leaves off whatever the reader chose, like
 * the places that are never cards), plus — while any shape is switched off — the unaccepted cards of
 * those shapes. A clause list is any-of, so a card is left off when it matches one.
 */
export function hideSuggestedShapes(always: Record<string, unknown>[] = []): SchemaProp {
  const base = always.map(clauseSource);
  const shapes = `{ 'data.pending': true, type: { in: ${HIDDEN_SHAPES} } }`;
  return { $: `count(${HIDDEN_SHAPES}) ? [${[...base, shapes].join(', ')}] : [${base.join(', ')}]` };
}

/** The address value after `shape` is put away or brought back, as expression source. */
const NEXT_HIDDEN = (shape: string, show: string) => {
  const without = `${HIDDEN_SHAPES}.filter(s, s != ${shape})`;
  const adding = `distinct(${HIDDEN_SHAPES}, [${shape}])`;
  return `join((${show}) ? ${without} : ${adding}, ',')`;
};

export interface ShapeFilterOptions {
  /**
   * An expression for the suggestions this canvas is drawing, as the transcribe module's rows
   * (`{ id, kind, entity }`): all of them on the space's canvas, the call's own on "This call".
   */
  proposals: string;
}

/**
 * The shape filter for a canvas's bar: a button that opens the shapes the suggestions are of, each
 * with how many are waiting and a box to show or put away. Marked while anything is put away, so a
 * narrowed canvas is never mistaken for a quiet one. Absent while there are no suggestions and no
 * filter — a canvas of agreed records has nothing to narrow.
 */
export function suggestionShapeFilter(opts: ShapeFilterOptions): SchemaNode {
  const rows = `${opts.proposals}.filter(p, p.kind != 'update')`;
  // Shapes with something waiting, and the ones put away even when nothing of them is waiting any more,
  // so a box that was unticked can always be ticked again.
  const shapes = `distinct(${rows}.map(p, p.entity), ${HIDDEN_SHAPES})`;
  const label = "(shape ? (recordTypes.displays[shape].label ?? shape) : 'Other')";
  const waiting = `count(${rows}.filter(p, p.entity == shape))`;
  return {
    type: '$if',
    props: {
      condition: { $: `count(${rows}) > 0 || count(${HIDDEN_SHAPES}) > 0` },
      then: {
        type: 'we-popover',
        props: { placement: 'bottom-start' },
        children: [
          {
            type: 'we-button',
            slot: 'trigger',
            props: { size: 'sm', variant: { $: `count(${HIDDEN_SHAPES}) ? 'soft' : 'ghost'` } },
            children: [
              { type: 'we-icon', props: { name: 'funnel' } },
              {
                $: `${RECORD_TYPES_WORD} + (count(${HIDDEN_SHAPES}) ? ' · ' + count(${HIDDEN_SHAPES}) + ' hidden' : '')`,
              },
            ],
          },
          {
            type: 'div',
            slot: 'content',
            children: [
              {
                type: 'Column',
                props: { bg: 'surface-raised', r: 'surface', p: '400', gap: 'peers', width: '280px', shadow: 'lg' },
                children: [
                  {
                    type: 'Row',
                    props: { ay: 'center', gap: 'related', width: '100%' },
                    children: [
                      {
                        type: 'we-text',
                        props: { variant: 'label', flex: '1' },
                        children: [{ $: `'Suggested ' + lower(${RECORDS_WORD})` }],
                      },
                      {
                        type: 'we-button',
                        props: {
                          size: 'xs',
                          variant: 'ghost',
                          disabled: { $: `!count(${HIDDEN_SHAPES})` },
                          onClick: { $invoke: 'navigation.setParam', args: [SHAPES_PARAM, null] },
                        },
                        children: ['Show all'],
                      },
                    ],
                  },
                  {
                    type: 'we-text',
                    props: { variant: 'footnote', color: 'text-muted' },
                    children: [
                      {
                        $: `'Switch off the ' + lower(${RECORD_TYPES_WORD}) + ' you are not looking at. Accepted ' + lower(${RECORDS_WORD}) + ' always show.'`,
                      },
                    ],
                  },
                  {
                    type: '$each',
                    props: { items: { $: shapes }, as: 'shape' },
                    children: [
                      {
                        type: 'we-checkbox',
                        props: {
                          size: 'sm',
                          checked: { $: `!(shape in ${HIDDEN_SHAPES})` },
                          onChange: {
                            $invoke: 'navigation.setParam',
                            args: [SHAPES_PARAM, { $: `${NEXT_HIDDEN('shape', 'event.detail')} || null` }],
                          },
                        },
                        children: [
                          {
                            type: 'we-text',
                            props: { variant: 'label' },
                            children: [{ $: `\`\${${label}} · \${${waiting}}\`` }],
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
    },
  };
}
