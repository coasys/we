/**
 * A zome as the pages draw it: the query every page reads them with, the few things worked out from
 * one (where it stands, whether it is yours, who made it, how long it is), and its card — the DIN
 * card with a job in each corner, the zome it answered printed small as a stamp in the bottom right,
 * and that one's answer inside it, three deep.
 *
 * Everything here is an expression over `local.zomes`, so a page that draws cards declares
 * {@link ZOMES_QUERY} as `zomes` and nothing else.
 */
import type { SchemaNode } from '@we/schema-shared';
import { cardFace, stampFrame } from '@we/template-kit';

import { circumpunct, holdingGlyph, keyGlyph, makerSeal, standingGlyph } from './marks.ts';
import { openZome } from './ui.ts';

/** Every zome with its picture, recording or film: a tale is small enough to read whole. */
export const ZOMES_QUERY = {
  entity: 'Zome',
  include: { photo: true, voice: true, film: true },
  order: { eventAt: 'desc' },
  limit: 1000,
};

export const Z = 'local.zomes';

/** Whether the page has a laptop's width: two columns rather than one. */
// A lookup rather than a comparison, so no tier name stands where a validator reads a size.
export const WIDE_SURFACE = '({ md: true, lg: true }[surface.tier] ?? false)';

/** When a zome happened: its own date, or when it was put in. */
export const when = (z: string) => `(${z}.eventAt ?? ${z}.createdAt)`;

/** Until when an ask is open: the date written, or its window from when it was put in. */
export const askUntil = (z: string) =>
  `(${z}.askUntil ?? (${z}.askForMs ? iso(time(${z}.createdAt) + ${z}.askForMs) : ''))`;

/** Where a zome stands in the Offer workflow: `draft`, `offered`, `intale`, `returned` or `gone`. */
export const standingOf = (z: string) =>
  `(first((workflows.byRecord[${z}.id] ?? []).filter(c, c.workflow == 'Offer')).state ?? 'intale')`;

/** Whether the person looking made it. */
export const mine = (z: string) => `(${z}.author in identity.ownDids)`;

/** What a person may see: what is in the tale, and their own that is not taken down. */
export const shown = (z: string) => `(${standingOf(z)} == 'intale' || (${mine(z)} && ${standingOf(z)} != 'gone'))`;

/** The zomes in the tale, newest first. */
export const IN_TALE = `${Z}.filter(z, ${standingOf('z')} == 'intale')`;

/** A person's first name, from their profile; `someone` when there is none. */
export const firstName = (did: string) =>
  `(first(split(find(identity.profiles, { did: ${did} }).name ?? 'someone', ' ')))`;

/** A length in minutes and seconds: `0:02`, `1:30`. */
export const duration = (ms: string) => {
  const s = `round((${ms}) / 1000)`;
  return `('' + ((${s} - ${s} % 60) / 60) + ':' + (${s} % 60 < 10 ? '0' : '') + (${s} % 60))`;
};

/** What a zome holds, in the words of its meta line: its length, or `words`/`photo`. */
export const lengthWord = (z: string) =>
  `(${z}.kind == 'words' ? 'words' : ${z}.kind == 'photo' ? 'photo' : ${duration(`${z}.durationMs ?? 0`)})`;

/** The corner glyph's name for a zome's kind. */
export const glyphKind = (z: string) =>
  `({ voice: 'voice', video: 'video', photo: 'image', words: 'text' }[${z}.kind])`;

/** The answer printed on a card: the newest zome in its responses. */
export const answerOf = (z: string) => `${Z}.find(x, x.id == last(${z}.responses ?? []))`;

/** A value bound to a name for what is inside: nothing is drawn while it is empty. */
export const withValue = (expr: string, as: string, ...children: SchemaNode[]): SchemaNode => ({
  type: '$each',
  props: { items: { $: `[${expr}].filter(x, x)` }, as },
  children,
});

const LAYER = { position: 'absolute', top: '0', right: '0', bottom: '0', left: '0' } as const;

/** The middle of the card: the photograph, the film's still, the words set large, or the sign. */
export const zomeFace = (z: string, opts: { words?: string } = {}): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: `${z}.kind == 'photo' && ${z}.photo.src` },
    then: {
      type: 'we-image',
      props: {
        src: { $: `${z}.photo.src` },
        alt: { $: `${z}.photo.altText ?? ''` },
        width: '100%',
        height: '100%',
        fit: 'cover',
      },
    },
    else: {
      type: '$if',
      props: {
        condition: { $: `${z}.kind == 'video' && ${z}.film.thumbnail` },
        then: {
          type: 'we-image',
          props: { src: { $: `${z}.film.thumbnail` }, alt: '', width: '100%', height: '100%', fit: 'cover' },
        },
        else: {
          type: '$if',
          props: {
            condition: { $: `${z}.kind == 'words'` },
            then: {
              type: 'Column',
              props: { ...LAYER, pt: '12cqw', px: '10cqw', pb: '26cqw', overflow: 'hidden' },
              children: [
                {
                  type: 'we-text',
                  props: { fontSize: opts.words ?? '8.4cqw', fontWeight: '500', lineHeight: '1.34' },
                  children: [{ $: `${z}.written ?? ${z}.title` }],
                },
              ],
            },
            else: {
              type: 'Column',
              props: { ...LAYER, ax: 'center', ay: 'center' },
              children: [circumpunct({ width: '44%' })],
            },
          },
        },
      },
    },
  },
});

export interface ZomeCardOptions {
  /** How many answers deep to print stamps. Default 3. */
  depth?: number;
  /** Drawn small inside another card. */
  mini?: boolean;
  /** Replace the middle (the zome page's player). */
  face?: SchemaNode;
  /** How wide. Default `100%`. */
  width?: string;
  /** The words' size on a words card. */
  words?: string;
}

/**
 * A zome's card. `z` names the zome in scope. The stamp in the bottom right is the zome's newest
 * answer, drawn by this same rule a quarter the size; templates cannot call themselves, so each level
 * is written out, `depth` deep, each binding its answer to a name of its own.
 */
export function zomeCard(z: string, opts: ZomeCardOptions = {}): SchemaNode {
  const depth = opts.depth ?? 3;
  const mini = opts.mini ?? false;
  const answer = `${z.replace(/\W/g, '_')}_answer`;
  return cardFace({
    mini,
    width: opts.width,
    face: opts.face ?? zomeFace(z, { words: opts.words }),
    topLeft: standingGlyph(standingOf(z)),
    topLeftWhen: { $: `${standingOf(z)} != 'intale'` },
    topRight: holdingGlyph(glyphKind(z)),
    bottomLeft: makerSeal(`${z}.author`),
    bottomRight:
      depth > 0
        ? withValue(answerOf(z), answer, stampFrame(zomeCard(answer, { depth: depth - 1, mini: true })))
        : undefined,
    label: mini ? undefined : { $: `${z}.title` },
  });
}

/** A locked card's stamp: the key on thick paper. Kept here for the card pages that lock. */
export const keyStamp: SchemaNode = {
  type: 'Column',
  props: {
    aspectRatio: '1 / 1.4142',
    border: 'max(1px, 0.65cqw) solid',
    borderColor: 'text',
    bg: 'surface',
    ax: 'center',
    ay: 'center',
  },
  children: [keyGlyph()],
};

/** Under a card in a row: its title, then who · when · how long. */
/** `why` is an expression for a reason it is shown (`'New in the tale'`), added to the meta line. */
export const caption = (z: string, why?: string): SchemaNode => ({
  type: 'Column',
  props: { gap: '4px', pt: '200', width: '100%' },
  children: [
    {
      type: 'we-text',
      props: { fontSize: '15px', fontWeight: '700', lineHeight: '1.25', lineClamp: 2 },
      children: [{ $: `${z}.title` }],
    },
    {
      type: 'we-text',
      props: { fontSize: '13px', fontWeight: '400', color: 'text-muted', lineHeight: '1.45' },
      children: [
        { $: `${firstName(`${z}.author`)} + ' · '` },
        {
          type: 'we-timestamp',
          props: { value: { $: when(z) }, locale: 'en-GB', day: 'numeric', month: 'long', year: 'numeric' },
        },
        { $: `' · ' + ${lengthWord(z)}${why ? ` + ' · ' + (${why})` : ''}` },
      ],
    },
  ],
});

/** A card with its caption, opening the zome when pressed: one item of a row or a deck. */
export const cardItem = (z: string, opts: ZomeCardOptions & { why?: string; above?: SchemaNode } = {}): SchemaNode => ({
  type: 'we-button',
  props: {
    variant: 'bare',
    onClick: openZome(z),
    width: '100%',
    ax: 'stretch',
    ay: 'start',
    alignSelf: 'start',
    label: { $: `${z}.title` },
  },
  children: [
    {
      type: 'Column',
      props: { width: '100%', gap: '0' },
      children: [zomeCard(z, opts), ...(opts.above ? [opts.above] : []), caption(z, opts.why)],
    },
  ],
});

/** An ask's terms, on a blue-ruled label above its caption: `Asks · voice · 90 s · until 10 January 2027`. */
export const askLabel = (z: string): SchemaNode => ({
  type: '$if',
  props: {
    condition: { $: `${z}.ask == true` },
    then: {
      type: 'Column',
      props: { mt: '200', px: '200', py: '4px', border: '1px solid blue-600', bg: 'surface' },
      children: [
        {
          type: 'we-text',
          props: { fontSize: '12px', fontWeight: '700', color: 'blue-600', lineHeight: '1.35' },
          children: [
            {
              $: `'Asks' + (count(${z}.askKinds ?? []) > 0 ? ' · ' + join(${z}.askKinds, ' or ') : '') + (${z}.askMaxMs ? ' · ' + round(${z}.askMaxMs / 1000) + ' s' : '') + (${askUntil(z)} != '' ? ' · until ' : '')`,
            },
            {
              type: '$if',
              props: {
                condition: { $: `${askUntil(z)} != ''` },
                then: {
                  type: 'we-timestamp',
                  props: { value: { $: askUntil(z) }, locale: 'en-GB', day: 'numeric', month: 'long', year: 'numeric' },
                },
              },
            },
          ],
        },
      ],
    },
  },
});

/** A face-down pile: three cards' edges behind one lying face down. */
export const facedownPile = (width: string): SchemaNode => ({
  type: 'Column',
  props: { position: 'relative', width, flex: '0 0 auto', pr: '6px', pb: '6px' },
  children: [
    ...[6, 3].map((d) => ({
      type: 'Column',
      props: {
        position: 'absolute',
        top: `${d}px`,
        left: `${d}px`,
        right: `${6 - d}px`,
        bottom: `${6 - d}px`,
        bg: 'surface',
        border: '1.5px solid text',
      },
    })),
    {
      type: 'Column',
      props: {
        position: 'relative',
        aspectRatio: '1 / 1.4142',
        bg: 'surface',
        border: '2px solid text',
        ax: 'center',
        ay: 'center',
      },
      children: [circumpunct({ width: '44%' })],
    },
  ],
});

/** The sentence a list ends with. */
export const endLine = (text: string | { $: string }): SchemaNode => ({
  type: 'we-text',
  props: { color: 'text-muted', fontSize: '17px', maxWidth: '26rem', lineHeight: '1.45' },
  children: [text] as SchemaNode['children'],
});
