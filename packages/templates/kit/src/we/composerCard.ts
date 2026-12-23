/**
 * A box to write to everyone, as a card at the head of a feed: the writer's face beside the line, and
 * under a rule the things to add to it and the button that sends it.
 *
 * The line is the compact composer with no field of its own (`framed: false`) — the card is the
 * field. Enter and Send run one handler, as `lineComposer`'s do. Its room is the theme's: the
 * `composer` card variant (`components.card.variants.composer`).
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

export interface ComposerCardOptions {
  /** The writer's face, drawn before the line. */
  face?: SchemaNode;
  /** What the empty line says. */
  placeholder: SchemaProp;
  /** What the button says. */
  sendLabel?: string;
  /** Sends one line — `event.text` and `event.marks`. */
  onSubmit: SchemaProp;
  /** The tools along the foot, before the send button: icon buttons that add to what is written. */
  tools?: SchemaNode[];
  /** "A send is in flight", for a caller whose write is slow: the button waits while it holds. */
  sending?: SchemaProp;
}

export function composerCard(opts: ComposerCardOptions): SchemaNode {
  const sendLabel = opts.sendLabel ?? 'Send';
  return {
    type: 'Card',
    props: { variant: 'composer', bg: 'surface', border: '1px solid border' },
    // The composer's own send, once it is ready: what the button presses.
    $localState: { sendLine: { type: 'function', initial: null } },
    children: [
      {
        type: 'Row',
        props: { gap: '250', ay: 'center' },
        children: [
          ...(opts.face ? [opts.face] : []),
          {
            type: 'Column',
            // The line in the reading size: it is what a person is about to say to everyone.
            props: { flex: '1', minWidth: '0', fontSize: '300' },
            children: [
              {
                type: 'BlockComposer',
                props: {
                  compact: true,
                  framed: false,
                  autoFocus: false,
                  handles: false,
                  placeholder: opts.placeholder,
                  onReady: { $setLocal: 'sendLine', value: { $: 'event.submit' } },
                  onSubmit: opts.onSubmit,
                },
              },
            ],
          },
        ],
      },
      {
        type: 'Row',
        props: {
          /* pinned: tools side by side */ gap: '50',
          ay: 'center',
          /* pinned: tools off the rule */ pt: '200',
          borderTop: '1px solid border',
        },
        children: [
          ...(opts.tools ?? []),
          { type: 'Row', props: { flex: '1' } },
          {
            type: 'we-button',
            props: {
              size: 'sm',
              variant: 'solid',
              label: sendLabel,
              ...(opts.sending === undefined ? {} : { disabled: opts.sending, loading: opts.sending }),
              onClick: { $callLocal: 'sendLine' },
            },
            children: [{ type: 'we-icon', props: { name: 'paper-plane-tilt' } }, sendLabel],
          },
        ],
      },
    ],
  };
}

/** One of a composer card's tools: a glyph button, named for a screen reader and on hover. */
export function composerTool(icon: string, label: string, onClick?: SchemaProp): SchemaNode {
  return {
    type: 'we-tooltip',
    props: { content: label },
    children: [
      {
        type: 'we-button',
        props: {
          variant: 'ghost',
          square: true,
          label,
          ...(onClick ? { onClick } : { disabled: true }),
        },
        children: [{ type: 'we-icon', props: { name: icon } }],
      },
    ],
  };
}
