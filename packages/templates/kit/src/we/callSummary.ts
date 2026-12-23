/**
 * A call as a feed draws it once it has ended: who was there and for how long, a line for each thing
 * it was read into — a topic, a decision, an action — and the ways on to its transcript, its page and
 * what is still waiting on somebody.
 *
 * One card rather than the call's lines, because a feed that showed every line said would bury the
 * messages between calls; the lines are a press away, on the call's own page.
 *
 * The card's look is the theme's: the card and its three bands are card variants
 * (`components.card.variants`), `call-summary` round the whole and `call-summary-head`,
 * `call-summary-lines` and `call-summary-foot` for each band's room. A theme that names none draws
 * a plain card with plain bands.
 */
import type { Content } from '@we/schema-kit';
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

export interface CallSummaryCardOptions {
  /** What the call was called. */
  title: Content;
  /** The line under it: when it ended, how long it ran, who was there. */
  detail?: Content;
  /** The faces of who was there, as `AvatarStack` takes them: `{ image, hash, initials }[]`. */
  faces?: SchemaProp;
  /** A glyph for the call, in its disc. Defaults to a phone. */
  icon?: string;
  /**
   * What the call was read into: the cells of `callSummaryLine`, spread, or an `$each` spreading them
   * per row — three cells a line.
   */
  lines?: SchemaNode[];
  /** The buttons along the foot, at its start: the transcript, the call's page. */
  actions?: SchemaNode[];
  /** What sits at the foot's end: the suggestions still waiting on somebody. */
  end?: SchemaNode;
  /** Whether there is anything to draw in the middle band. Drawn when there is, by default. */
  hasLines?: SchemaProp;
}

/** One band of the card: a card variant the theme gives its room, laid out as `direction` says. */
const band = (variant: string, props: Record<string, SchemaProp>, children: SchemaNode[]): SchemaNode => ({
  type: 'Card',
  props: { variant, ...props },
  children,
});

export function callSummaryCard(opts: CallSummaryCardOptions): SchemaNode {
  const head = band('call-summary-head', { direction: 'row', ay: 'center', borderBottom: '1px solid border' }, [
    {
      type: 'we-icon-tile',
      props: { name: opts.icon ?? 'phone', tone: 'success', size: 'lg' },
    },
    {
      type: 'Column',
      props: { flex: '1', minWidth: '0' },
      children: [
        { type: 'we-text', props: { fontWeight: 'semibold', truncate: true }, children: [opts.title] },
        ...(opts.detail
          ? [
              {
                type: 'we-text',
                props: { fontSize: '100', color: 'text-faint', truncate: true },
                children: [opts.detail],
              } as SchemaNode,
            ]
          : []),
      ],
    },
    ...(opts.faces
      ? [
          {
            type: 'AvatarStack',
            props: { avatars: opts.faces, max: 5, size: 'xs', fill: 'vivid', edge: 'chrome', edgeWidth: '200' },
          } as SchemaNode,
        ]
      : []),
  ]);
  // Tag, words, end mark: the tags as wide as the widest, and never narrower than "Decision" needs, so
  // two cards' words line up whichever tags each has; the words take the rest.
  const grid: SchemaNode = {
    type: 'Grid',
    props: {
      template: 'minmax(4.625rem, max-content) minmax(0, 1fr) auto',
      rowGap: '200',
      columnGap: '250',
      ay: 'baseline',
    },
    children: opts.lines ?? [],
  };
  const lines: SchemaNode[] = opts.lines?.length
    ? [
        opts.hasLines === undefined
          ? band('call-summary-lines', {}, [grid])
          : { type: '$if', props: { condition: opts.hasLines, then: band('call-summary-lines', {}, [grid]) } },
      ]
    : [];
  const foot: SchemaNode[] =
    opts.actions?.length || opts.end
      ? [
          band('call-summary-foot', { direction: 'row', ay: 'center', wrap: true }, [
            ...(opts.actions ?? []),
            { type: 'Row', props: { flex: '1' } },
            ...(opts.end ? [opts.end] : []),
          ]),
        ]
      : [];
  return {
    type: 'Card',
    props: { variant: 'call-summary', bg: 'surface', border: '1px solid border', overflow: 'hidden' },
    children: [head, ...lines, ...foot],
  };
}

export interface CallSummaryLineOptions {
  /** What kind of thing the line is: "Topic", "Decision", "Action". */
  tag: Content;
  /** The tag's colour family: `cyan`, `purple`, `orange`. */
  tone: SchemaProp;
  /** Words set strong before the rest — who an action is on. */
  lead?: Content;
  /** What it says. */
  text: Content;
  /** A mark at the line's end — where a topic stands in its flow. */
  end?: SchemaNode;
}

/**
 * One line of a call's summary, as the three cells of the card's grid: its tag, what it says, and a
 * mark at its end. A grid rather than a row each, so every tag is as wide as the widest and the words
 * after them start at one edge down the card, whatever the tags say in the reader's language.
 */
export function callSummaryLine(opts: CallSummaryLineOptions): SchemaNode[] {
  return [
    {
      type: 'we-badge',
      props: { tone: opts.tone, size: 'sm', variant: 'soft', width: '100%' },
      children: [opts.tag],
    },
    {
      type: 'we-text',
      props: { minWidth: '0' },
      children: [
        ...(opts.lead
          ? [
              { type: 'we-text', props: { inline: true, fontWeight: 'semibold' }, children: [opts.lead] } as SchemaNode,
              ' ',
            ]
          : []),
        opts.text,
      ],
    },
    // Always a cell of its own, even when what goes in it draws nothing (an `$if` on a state not yet
    // set): a missing third cell would pull the next line's tag up into this one's end.
    { type: 'Row', props: { ay: 'center' }, children: opts.end ? [opts.end] : [] },
  ];
}
