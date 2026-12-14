/**
 * The tale laid out as tables of piles: a stretch of time (a Game, a Spin, a day) is a pile of the
 * zomes put in during it. Its depth shows as edges beneath the top card (one edge for a few, up to
 * three for many), and the top card is the one that drew the most answers. A stretch with nothing in
 * it is a place on the table marked out but empty: sand once it has been lived, dashed while it is
 * still ahead, outlined in blue where now is. Pressing a pile spreads it into the table it holds.
 *
 * Stretches come from the space's calendar (`calendarBoundaries`), so a calendar of other units lays
 * out its own tables.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

import { CAL, NOW } from './mementer.ts';
import { pencil } from './ui.ts';
import { shown, when, withValue, Z, zomeCard } from './zomes.ts';

export const NOW_MS = `time(${NOW})`;

/** The zomes a person may see, worked out once per page and bound by this name. */
export const SEEN = 'seen';
export const SEEN_EXPR = `${Z}.filter(z, ${shown('z')})`;

/** A value worked out once and named for what is inside, drawn even when it is empty. */
export const bind = (expr: string, as: string, ...children: SchemaNode[]): SchemaNode => ({
  type: '$each',
  props: { items: { $: `[${expr}]` }, as },
  children,
});

/** The zomes put in during a stretch (`start`/`end` in ms), newest first. */
export const zomesIn = (u: string) =>
  `${SEEN}.filter(z, time(${when('z')}) >= ${u}.start && time(${when('z')}) < ${u}.end)`;

/** The pile's top card: the one with the most answers, the newest among equals. */
const topOf = (zs: string) =>
  `first(sortBy(${zs}.map(z, put(z, 'answers', count(z.responses ?? []))), 'answers', 'desc'))`;

/** A stretch's rows across a range, from the calendar. */
export const stretches = (unit: string, from: string, to: string) =>
  `calendarBoundaries({ calendar: ${CAL}, unit: '${unit}', from: ${from}, to: ${to} })`;

/** A pile's meta line: pencil, small. */
export const PILE_META = { fontSize: '13px', lineHeight: '1.45' } as const;

export interface PileOptions {
  /** The stretch in scope: a calendar position with `start` and `end` in ms. */
  unit: string;
  /** Where pressing it goes. Absent, or with nothing in it, the pile is not pressable. */
  onClick?: SchemaProp[];
  /** The title under it. */
  label: unknown[];
  /** A line under the title, in pencil: its words, or a node drawn in its place. */
  sub?: unknown[] | SchemaNode;
  /** Only a small name under it, centred: for the 28 days of a Spin. */
  compact?: boolean;
  /** Whether it is the one chosen (a day whose zomes are shown below): drawn raised. */
  chosen?: string;
}

/** A pile: the stack, its name, its count. `as` names the bound zome list inside (unique per nesting). */
export function pile(opts: PileOptions): SchemaNode {
  const u = opts.unit;
  const zs = `${u}_zomes`;
  const n = `count(${zs})`;
  const lived = `${u}.end <= ${NOW_MS}`;
  const isNow = `(${u}.start <= ${NOW_MS} && ${NOW_MS} < ${u}.end)`;
  const top = `${u}_top`;
  const edge = (k: number, more: number): SchemaNode => ({
    type: '$if',
    props: {
      condition: { $: `${n} > ${more}` },
      then: {
        type: 'Column',
        props: {
          position: 'absolute',
          top: '0',
          left: '0',
          width: '100%',
          height: '100%',
          bg: 'surface',
          border: '1px solid',
          borderColor: 'color-mix(in srgb, var(--we-role-text) 55%, transparent)',
          x: `${k * 3.5}cqw`,
          y: `${k * 3.5}cqw`,
          rotate: (k - 2) * 0.9,
        },
      },
    },
  });
  const stack: SchemaNode = {
    type: 'Column',
    props: {
      position: 'relative',
      width: '100%',
      aspectRatio: '1 / 1.4142',
      containerUnits: true,
      bg: { $: `${n} == 0 && ${lived} ? 'surface-sunken' : 'transparent'` },
      border: { $: `${n} == 0 && !(${lived}) ? '1px dashed' : '0'` },
      borderColor: 'border',
    },
    children: [
      // One edge for two or three, two for up to nine, three for ten and more.
      edge(3, 9),
      edge(2, 3),
      edge(1, 1),
      withValue(topOf(zs), top, {
        type: 'Column',
        props: { position: 'absolute', top: '0', left: '0', width: '100%', height: '100%' },
        children: [zomeCard(top, { depth: 0, mini: true, words: '9cqw' })],
      }),
    ],
  };
  const framed: SchemaNode = {
    type: 'Column',
    props: {
      width: '100%',
      p: '3px',
      m: '-5px',
      border: '2px solid',
      borderColor: { $: `${isNow} ? 'blue' : 'transparent'` },
      ...(opts.chosen ? { y: { $: `${opts.chosen} ? '-4px' : '0'` } } : {}),
    },
    children: [stack],
  };
  const words: SchemaNode = opts.compact
    ? pencil(opts.label, {
        fontSize: '13px',
        textAlign: 'center',
        width: '100%',
        color: { $: `${isNow} ? 'blue' : 'text-muted'` },
        fontWeight: { $: `${isNow} ? '700' : '400'` },
      })
    : {
        type: 'Column',
        props: { gap: '1px', pt: '200', width: '100%' },
        children: [
          {
            type: 'we-text',
            props: { fontSize: '16px', fontWeight: '800', lineHeight: '1.15' },
            children: opts.label as SchemaNode['children'],
          },
          ...(opts.sub ? [Array.isArray(opts.sub) ? pencil(opts.sub, PILE_META) : opts.sub] : []),
          pencil([{ $: `${n} == 0 ? '' : ${n} == 1 ? '1 zome' : ${n} + ' zomes'` }], { fontSize: '13px' }),
        ],
      };
  const body: SchemaNode = {
    type: 'Column',
    props: { gap: opts.compact ? '6px' : '0', width: '100%', minWidth: '0' },
    children: [framed, words],
  };
  return bind(
    zomesIn(u),
    zs,
    opts.onClick
      ? {
          type: 'we-button',
          props: {
            variant: 'bare',
            onClick: opts.onClick,
            width: '100%',
            ax: 'stretch',
            ay: 'start',
            alignSelf: 'start',
            fontWeight: '400',
            label: { $: `''` },
          },
          children: [body],
        }
      : body,
  );
}

/** "1 Jan to 28 Jan": a stretch's first and last day. */
export const dayRange = (u: string): unknown[] => [
  {
    type: 'we-timestamp',
    props: { value: { $: `iso(${u}.start + 43200000)` }, locale: 'en-GB', day: 'numeric', month: 'short' },
  },
  ' to ',
  {
    type: 'we-timestamp',
    props: { value: { $: `iso(${u}.end - 43200000)` }, locale: 'en-GB', day: 'numeric', month: 'short' },
  },
];

/** A table's head: a way back, the title with a small note beside it, and links to either side. */
export function tableHead(opts: {
  back: { label: unknown; onClick: SchemaProp[] };
  title: unknown[];
  /** The title's size: `xl` for a Game, `l` for the Spin's longer name. */
  size?: 'xl' | 'l';
  note?: unknown[];
  links: Array<{ label: unknown; onClick: SchemaProp[]; when?: string }>;
}): SchemaNode {
  const link = (label: unknown, onClick: SchemaProp[], props: Record<string, unknown> = {}): SchemaNode => ({
    type: 'we-button',
    props: { variant: 'bare', onClick, alignSelf: 'start' },
    children: [
      {
        type: 'we-text',
        props: { tag: 'span', fontSize: '17px', fontWeight: '400', color: 'text-muted', ...props },
        children: (Array.isArray(label) ? label : [label]) as SchemaNode['children'],
      },
    ],
  });
  return {
    type: 'Column',
    props: { gap: '200', width: '100%' },
    children: [
      link(['‹ ', opts.back.label], opts.back.onClick, { fontWeight: '700' }),
      {
        type: 'Row',
        props: { gap: '300', ay: 'end', wrap: true, pt: '500' },
        children: [
          {
            type: 'we-text',
            props: {
              variant: 'heading-xl',
              tag: 'h1',
              fontSize: opts.size === 'l' ? 'clamp(28px, 5vw, 34px)' : 'clamp(36px, 8vw, 52px)',
              fontStretch: '118%',
              lineHeight: '1.05',
            },
            children: opts.title as SchemaNode['children'],
          },
          ...(opts.note ? [pencil(opts.note, { fontSize: '19px', fontWeight: '500', pb: '6px' })] : []),
        ],
      },
      {
        type: 'Row',
        props: { gap: '400', wrap: true },
        children: opts.links.map((l) => {
          const node = link(l.label, l.onClick, { textDecoration: 'underline' });
          return l.when ? { type: '$if', props: { condition: { $: l.when }, then: node } } : node;
        }),
      },
    ],
  };
}
