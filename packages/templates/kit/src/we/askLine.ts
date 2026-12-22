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
 */
export function askLine(opts: AskLineOptions): SchemaNode {
  return {
    type: 'Row',
    props: {
      /* pinned: no family: the mock's sheet measure */ gap: '200',
      ay: 'center',
      height: 'var(--we-size-1100)',
      px: '250',
      r: 'input',
      border: '1px solid border',
      bg: 'surface-sunken',
      ...opts.props,
    },
    children: [
      { type: 'we-icon', props: { name: 'sparkle', size: '400', color: 'accent-text' } },
      {
        type: 'we-input',
        props: {
          flex: '1',
          bg: 'transparent',
          border: 'none',
          px: '0',
          color: 'text-muted',
          value: { $: `local.${opts.words}` },
          placeholder: opts.placeholder,
          onInput: { $setLocal: opts.words, value: { $: 'event.detail' } },
          ...(opts.onFocus !== undefined && { onFocus: opts.onFocus }),
          onKeyDown: {
            $if: { condition: { $: `arg.detail.key == 'Enter' && trim(local.${opts.words})` }, then: opts.send },
          },
        },
      },
      {
        type: 'we-text',
        props: { fontSize: '50', color: 'text-faint', px: '100', r: '250', border: '1px solid border' },
        children: ['Enter'],
      },
    ],
  };
}
