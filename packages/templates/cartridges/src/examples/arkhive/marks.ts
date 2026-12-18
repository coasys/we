/**
 * Arkhive's marks: the zome's sign (a ring with a dot), a maker's seal, what a card holds, where it
 * stands, and the key — each a `we-shape` with its geometry written out here, so a card drawn with
 * them is still a plain template a person can open and edit.
 *
 * Colours are theme roles and palette positions, never hex: the Arkhive theme sets what `text`,
 * `surface` and `accent` are, and a space restyling it restyles these.
 */
import type { SchemaNode, SchemaProp } from '@we/schema-shared';

/** A value written into an expression as a literal. */
const lit = (value: unknown) => JSON.stringify(value);

/** A point on a circle about the centre of a 100-unit box, clockwise from 12 o'clock. */
const at = (turn: number, r: number) => {
  const a = turn * 2 * Math.PI;
  return `${+(50 + r * Math.sin(a)).toFixed(2)} ${+(50 - r * Math.cos(a)).toFixed(2)}`;
};

// ─── The zome's sign ──────────────────────────────────────────────────────────────────────────────

export interface CircumpunctOptions {
  /** The disc inside the ring: a colour, or `none` to show what is behind. Default `none`. */
  fill?: string;
  /** The ring and dot. Default `text`. */
  ink?: string;
  /** The colour of the beads. Default `accent`. */
  bead?: string;
  /** How many moments are finished, as an expression: up to twelve beads outside the ring. */
  laps?: string;
  /**
   * How far round the current moment is, 0–1, as an expression: drawn as a sweep over the ring from
   * twelve o'clock, so a recording shows where it is in its ninety seconds.
   */
  sweep?: string;
  /** The sweep's colour. Default `accent`. */
  sweepInk?: string;
  /** What is being recorded, drawn in the centre in place of the dot. */
  mode?: 'voice' | 'video' | 'photo';
  /** How wide it is drawn. Default `100%` of where it is placed. */
  width?: string;
  /** 0–1. */
  opacity?: number;
}

/** How long the ring is, in the 100-unit box: a sweep is dashed this far round when complete. */
const SWEEP_LENGTH = +(2 * Math.PI * 48).toFixed(2);

/** The twelve places a bead can sit, at r56 outside the ring, the first one twelfth past the top. */
export const BEADS = Array.from({ length: 12 }, (_, i) => {
  const [cx, cy] = at((i + 1) / 12, 56)
    .split(' ')
    .map(Number);
  return { n: i + 1, cx, cy, r: 2.6 };
});

const MODE_GLYPHS: Record<NonNullable<CircumpunctOptions['mode']>, (ink: string) => SchemaProp[]> = {
  voice: (ink) => [
    { x: 46.5, y: 40, width: 7, height: 12, rx: 3.5, fill: ink },
    { d: 'M43 50a7 7 0 0 0 14 0M50 57v3', stroke: ink, strokeWidth: 3, cap: 'round' },
  ],
  video: (ink) => [
    { x: 40, y: 43, width: 13, height: 14, rx: 2.5, stroke: ink, strokeWidth: 3, join: 'round' },
    { d: 'M53 48l7-3.5v11L53 52z', stroke: ink, strokeWidth: 3, join: 'round' },
  ],
  photo: (ink) => [
    {
      d: 'M39 46.5a2 2 0 0 1 2-2h3l1.7-2.5h8.6L56 44.5h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H41a2 2 0 0 1-2-2z',
      stroke: ink,
      strokeWidth: 3,
      join: 'round',
    },
    { cx: 50, cy: 51, r: 4.2, stroke: ink, strokeWidth: 3 },
  ],
};

/**
 * The zome's sign: a ring with a dot at its centre, the ring 4% of the diameter and the dot 8%, at
 * any size. Finished moments of a recording show as beads outside the ring, so a long recording
 * reads as laps rather than progress toward an end.
 */
export function circumpunct(opts: CircumpunctOptions = {}): SchemaNode {
  const ink = opts.ink ?? 'text';
  const base: SchemaProp[] = [
    { cx: 50, cy: 50, r: 48, fill: opts.fill ?? 'none' },
    { cx: 50, cy: 50, r: 48, stroke: ink, strokeWidth: 4 },
    ...(opts.mode ? MODE_GLYPHS[opts.mode](ink) : [{ cx: 50, cy: 50, r: 4, fill: ink }]),
  ];
  const beads = BEADS.map(({ n, cx, cy, r }) => ({ n, cx, cy, r, fill: opts.bead ?? 'accent' }));
  // The ring as one path from twelve o'clock, clockwise, dashed as far as the moment has gone.
  const sweep = opts.sweep
    ? `[{ d: 'M50 2A48 48 0 1 1 49.99 2', stroke: ${lit(opts.sweepInk ?? 'accent')}, strokeWidth: 4, cap: 'butt', dash: '' + round(min(max(${opts.sweep}, 0), 1) * ${SWEEP_LENGTH}, 2) + ' ${SWEEP_LENGTH + 1}' }]`
    : '[]';
  const dynamic = opts.laps || opts.sweep;
  return {
    type: 'we-shape',
    props: {
      width: opts.width ?? '100%',
      aspectRatio: '1',
      ...(opts.opacity !== undefined ? { opacity: opts.opacity } : {}),
      marks: dynamic
        ? { $: `concat(${lit(base)}, ${sweep}, ${lit(beads)}.filter(b, b.n <= (${opts.laps ?? 0})))` }
        : base,
    },
  };
}

// ─── A maker's seal ───────────────────────────────────────────────────────────────────────────────

/**
 * The four inks a seal is printed in: ink, blue, a dark green and the sun's ochre. Palette positions,
 * so a theme's palette moves them with it.
 */
export const SEAL_INKS = ['text', 'blue-600', 'green-700', 'orange-600'] as const;

/**
 * The eight sectors between r22 and r46, each with the bit of the seal's number that turns it on.
 * Bits 2–9 of a ten-bit hash, so the two below choose the ink independently of the pattern.
 */
export const SEAL_SECTORS = Array.from({ length: 8 }, (_, i) => ({
  w: 4 * 2 ** i,
  d: `M${at(i / 8, 22)} L${at(i / 8, 46)} A46 46 0 0 1 ${at((i + 1) / 8, 46)} L${at((i + 1) / 8, 22)} A22 22 0 0 0 ${at(i / 8, 22)} Z`,
}));

export interface MakerSealOptions {
  /** The seal's ground. Default `surface`. */
  paper?: string;
  /** The outer and inner rings. Default `text`. */
  ink?: string;
  /** The four inks to choose from. Default {@link SEAL_INKS}. */
  inks?: readonly string[];
  /** Read out as "Made by …"; unset, the seal is decoration beside a written name. */
  labelled?: boolean;
  /** How wide it is drawn. Default `100%` of where it is placed. */
  width?: string;
}

/**
 * A person's seal: eight sectors set from their name, printed in one of four inks. The same name
 * always gives the same seal, so who made what reads without a photograph.
 *
 * `name` is an expression for the maker's name (or any stable value: a DID).
 */
export function makerSeal(name: string, opts: MakerSealOptions = {}): SchemaNode {
  const ink = opts.ink ?? 'text';
  const inks = lit(opts.inks ?? SEAL_INKS);
  const h = `hash(${name}, 1024)`;
  const pick = `${inks}[${h} % 4]`;
  const marks =
    `concat([{ cx: 50, cy: 50, r: 48, fill: ${lit(opts.paper ?? 'surface')}, stroke: ${lit(ink)}, strokeWidth: 3 }], ` +
    `${lit(SEAL_SECTORS)}.filter(s, ${h} % (2 * s.w) >= s.w).map(s, { d: s.d, fill: ${pick} }), ` +
    `[{ cx: 50, cy: 50, r: 22, stroke: ${lit(ink)}, strokeWidth: 2 }, { cx: 50, cy: 50, r: 4, fill: ${pick} }])`;
  return {
    type: 'we-shape',
    props: {
      width: opts.width ?? '100%',
      aspectRatio: '1',
      marks: { $: marks },
      ...(opts.labelled ? { label: { $: `'Made by ' + ${name}` } } : {}),
    },
  };
}

// ─── Corner glyphs ────────────────────────────────────────────────────────────────────────────────

const line = (ink: string) => ({ stroke: ink, strokeWidth: 2, cap: 'round', join: 'round' });

/** What a card holds, by kind: a voice, a video, a photo, or words. */
export const HOLDING_GLYPHS = (ink = 'text') => ({
  video: [
    { x: 2.5, y: 6.5, width: 13, height: 11, rx: 1.5, ...line(ink) },
    { d: 'M15.5 10.5 21.5 7v10l-6-3.5z', ...line(ink) },
  ],
  text: [{ d: 'M4 6h16M4 10.5h16M4 15h16M4 19.5h9', ...line(ink) }],
  image: [
    {
      d: 'M2.5 8.5a1.5 1.5 0 0 1 1.5-1.5h3l1.8-2.5h6.4L17 7h3a1.5 1.5 0 0 1 1.5 1.5v10A1.5 1.5 0 0 1 20 20H4a1.5 1.5 0 0 1-1.5-1.5z',
      ...line(ink),
    },
    { cx: 12, cy: 13, r: 3.6, ...line(ink) },
  ],
  voice: [
    { x: 9, y: 2.5, width: 6, height: 11.5, rx: 3, ...line(ink) },
    { d: 'M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5v4', ...line(ink) },
  ],
});

/** The words for what a card holds, as a reader hears them. */
export const HOLDING_WORDS = { video: 'Video', text: 'Words', image: 'Photo', voice: 'Voice' } as const;

/**
 * What a card holds, for its top-right corner. `kind` is an expression answering `voice`, `video`,
 * `image` or `text`; anything else draws the voice.
 */
export function holdingGlyph(kind: string, opts: { ink?: string; size?: string } = {}): SchemaNode {
  const g = HOLDING_GLYPHS(opts.ink);
  const pick = (table: Record<string, unknown>) =>
    `(${kind}) == 'video' ? ${lit(table.video)} : (${kind}) == 'text' ? ${lit(table.text)} : (${kind}) == 'image' ? ${lit(table.image)} : ${lit(table.voice)}`;
  return {
    type: 'we-shape',
    props: {
      viewBox: '0 0 24 24',
      width: opts.size ?? '1rem',
      aspectRatio: '1',
      marks: { $: pick(g) },
      label: { $: pick(HOLDING_WORDS) },
    },
  };
}

/** Where a card stands, when that is anything but simply in the tale. */
export type Standing = 'draft' | 'offered' | 'returned' | 'locked' | 'gone' | 'intale';

/** The words for where a card stands. */
export const STANDING_WORDS: Record<Standing, string> = {
  draft: 'Yours, not finished',
  offered: 'Offered, waiting',
  returned: 'Sent back',
  locked: 'Opens with a key',
  gone: 'Taken down',
  intale: 'In the tale',
};

const RING = { cx: 12, cy: 12, r: 8.5 };

/** The mark for each standing: dashed is yours and unfinished, outlined is someone else's, a key is locked. */
export const STANDING_GLYPHS: Record<Standing, object[]> = {
  draft: [{ ...RING, ...line('green-600'), dash: '3.2 2.6' }],
  offered: [{ ...RING, ...line('blue-600') }],
  returned: [
    { ...RING, ...line('danger') },
    { d: 'M14.8 8.6 10.4 12l4.4 3.4', ...line('danger') },
  ],
  locked: [
    { cx: 9, cy: 10, r: 4.2, ...line('text') },
    { d: 'M12.2 12.6 20 20.4M16.4 16.8l2-2M18.6 19l2-2', ...line('text') },
  ],
  gone: [{ ...RING, ...line('text-muted'), dash: '2 2.4' }],
  intale: [{ ...RING, ...line('text'), fill: 'green-500' }],
};

/**
 * Where a card stands, for its top-left corner. `standing` is an expression answering one of
 * {@link Standing}; the caller leaves the corner out for `intale`, the ordinary state.
 */
export function standingGlyph(standing: string, opts: { size?: string } = {}): SchemaNode {
  const pick = (table: Record<string, unknown>, otherwise: string) =>
    (Object.keys(table) as Standing[]).reduceRight(
      (rest, key) => `(${standing}) == '${key}' ? ${lit(table[key])} : ${rest}`,
      otherwise,
    );
  return {
    type: 'we-shape',
    props: {
      viewBox: '0 0 24 24',
      width: opts.size ?? '1.1rem',
      aspectRatio: '1',
      marks: { $: pick(STANDING_GLYPHS, '[]') },
      label: { $: pick(STANDING_WORDS, "''") },
    },
  };
}

/** A key: what opens a locked card, drawn on thick paper where a stamp would be. */
export function keyGlyph(opts: { ink?: string; width?: string } = {}): SchemaNode {
  const ink = opts.ink ?? 'text';
  return {
    type: 'we-shape',
    props: {
      viewBox: '0 0 24 24',
      width: opts.width ?? '62%',
      aspectRatio: '1',
      marks: [
        { cx: 8, cy: 12, r: 4.5, ...line(ink) },
        { d: 'M12.5 12h9M18 12v3.5M21 12v2.5', ...line(ink) },
      ],
    },
  };
}
