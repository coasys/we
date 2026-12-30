import type { SchemaNode, SchemaProp } from '@we/schema-shared';

export interface AskLineOptions {
  /** The local holding what was typed. */
  words: string;
  /** What to ask for, as an example of the words a person might use. */
  placeholder: string;
  /** What Enter does once something is typed: usually closing the sheet and handing the words to the assistant. */
  send: SchemaProp | SchemaProp[];
  /** Run when the line takes focus, for a sheet that marks the door it belongs to. */
  onFocus?: SchemaProp;
  /** The line's own box, over the sheet's sunken field: a line laid over a canvas sits on the surface, say. */
  props?: Record<string, SchemaProp>;
}

/**
 * A line to describe something in words, for the assistant to make: a sparkle, the words, and the
 * Enter that sends them. Sheets that can make a thing by hand put it beside their choices, so a
 * person who knows what they want can say it instead of picking.
 *
 * One field, with the sparkle and the Enter in its own start and end: its focus ring then goes round
 * the whole line. Drawn as a field inside a box of its own, the ring went round the words alone and
 * read as a field inside a field.
 */
export function askLine(opts: AskLineOptions): SchemaNode {
  return {
    type: 'we-input',
    props: {
      height: 'var(--we-size-1100)',
      px: '250',
      r: 'input',
      border: '1px solid border',
      bg: 'surface-sunken',
      color: 'text-muted',
      ...opts.props,
      value: { $: `local.${opts.words}` },
      placeholder: opts.placeholder,
      onInput: { $setLocal: opts.words, value: { $: 'event.detail' } },
      ...(opts.onFocus !== undefined && { onFocus: opts.onFocus }),
      onKeyDown: {
        $if: { condition: { $: `arg.detail.key == 'Enter' && trim(local.${opts.words})` }, then: opts.send },
      },
    },
    children: [
      {
        type: 'we-icon',
        slot: 'start',
        props: {
          name: 'sparkle',
          size: '400',
          color: 'accent-text',
          /* pinned: no family: the mock's sheet measure */ mr: '200',
        },
      },
      {
        type: 'we-text',
        slot: 'end',
        props: { fontSize: '50', color: 'text-faint', px: '100', r: '250', border: '1px solid border', ml: '200' },
        children: ['Enter'],
      },
    ],
  };
}
