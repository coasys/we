/**
 * Arkhive's frame: the tale's name top left, the four places (Tale, Today, Mine, Mementer) top
 * right, the zome button in the bottom left corner and the corner Mementer in the bottom right. On a
 * phone the four places go along the bottom with the zome button in the middle, and the Mementer is
 * the last tab instead of a corner.
 *
 * The zome button opens the drawer of ways to put something in: voice, video, photo, words, a file
 * that already exists, or a new card. Each opens the recording page (`/record?kind=`) or the card
 * page (`/card?make=new`).
 */
import type { SchemaNode, TemplateSchema } from '@we/schema-shared';
import { VIEWS_MARKER } from '@we/schema-shared';

import { cornerMementer } from './corner.ts';
import { circumpunct } from './marks.ts';
import { goTo, GUTTER, icon, SEGMENT, TOP_ID } from './ui.ts';

/** The four places, and the pages that count as being in each. */
export const PLACES = [
  {
    segment: 'tale',
    label: 'Tale',
    icon: 'map-trifold',
    within: ['tale', 'years', 'game', 'spin', 'zome', 'card', 'round', 'story'],
  },
  { segment: 'today', label: 'Today', icon: 'sun-horizon', within: ['today'] },
  { segment: 'mine', label: 'Mine', icon: 'user-circle', within: ['mine', 'record'] },
  { segment: 'mementer', label: 'Mementer', icon: 'clock-countdown', within: ['mementer'] },
] as const;

const inPlace = (within: readonly string[]) => `${SEGMENT} in ${JSON.stringify(within)}`;

/** One place in the nav: icon and label, the current one on an ink-8% pill. */
const placeLink = (place: (typeof PLACES)[number], phone: boolean): SchemaNode => ({
  type: 'we-button',
  props: {
    variant: 'bare',
    label: place.label,
    onClick: goTo(`~/${place.segment}`),
    ...(phone ? { flex: '1 1 0' } : {}),
  },
  children: [
    {
      type: phone ? 'Column' : 'Row',
      props: {
        ay: 'center',
        ax: 'center',
        gap: phone ? '0' : '200',
        px: phone ? '100' : '300',
        py: phone ? '100' : '200',
        r: 'pill',
        bg: { $: `${inPlace(place.within)} ? 'control-surface' : 'transparent'` },
        hoverProps: { bg: 'control-surface' },
      },
      children: [
        icon(place.icon, { size: phone ? 'md' : 'sm', weight: { $: `${inPlace(place.within)} ? 'fill' : 'regular'` } }),
        {
          type: 'we-text',
          props: { tag: 'span', fontSize: phone ? '12px' : '15px', fontWeight: '700', lineHeight: '1' },
          children: [place.label],
        },
      ],
    },
  ],
});

/** The ways to put something in, as the drawer lists them. */
export const DRAWER = [
  { label: 'Voice', icon: 'microphone', kind: 'voice' },
  { label: 'Video', icon: 'video-camera', kind: 'video' },
  { label: 'Photo', icon: 'camera', kind: 'photo' },
  { label: 'Words', icon: 'text-aa', kind: 'words' },
  { label: 'Add one you have', icon: 'paperclip', kind: 'file' },
] as const;

const drawer: SchemaNode = {
  type: 'we-menu',
  children: [
    ...DRAWER.map((item) => ({
      type: 'we-menu-item',
      props: { dismiss: true, onSelect: goTo('~/record', `{ kind: '${item.kind}' }`) },
      children: [icon(item.icon, { size: 'sm', slot: 'start' }), item.label],
    })),
    {
      type: 'we-menu-item',
      props: { dismiss: true, onSelect: goTo('~/card', "{ make: 'new' }") },
      children: [icon('cards', { size: 'sm', slot: 'start' }), 'Create a card'],
    },
  ],
};

/** The zome button: the ring alone, opening the drawer. */
const zomeButton = (size: string, placement: string): SchemaNode => ({
  type: 'we-popover',
  props: { placement },
  children: [
    {
      type: 'we-button',
      slot: 'trigger',
      props: { variant: 'bare', label: 'Put something in the tale', r: 'full' },
      children: [
        {
          type: 'Column',
          props: { width: size, height: size, bg: 'surface', r: 'full' },
          children: [circumpunct({ width: size })],
        },
      ],
    },
    { type: 'div', slot: 'content', children: [drawer] },
  ],
});

/** Top of every page: the tale's name, and from a laptop's width up the four places. */
const header: SchemaNode = {
  type: 'Row',
  props: { width: '100%', ax: 'between', ay: 'center', px: GUTTER, py: '300', gap: '400' },
  children: [
    {
      type: 'we-button',
      props: { variant: 'bare', onClick: goTo('~/tale') },
      children: [
        {
          type: 'we-text',
          props: { tag: 'span', fontSize: '15px', fontWeight: '800', fontStretch: '118%', lineHeight: '1.2' },
          children: [{ $: "spaceSettings.currentSpace.name ?? 'The tale'" }],
        },
      ],
    },
    {
      type: 'Row',
      props: { display: 'none', gap: '100', ay: 'center', mdUpProps: { display: 'flex' } },
      children: PLACES.map((place) => placeLink(place, false)),
    },
  ],
};

/** On a phone: the places along the bottom, the zome button in the middle. */
const tabBar: SchemaNode = {
  type: 'Row',
  props: {
    position: 'sticky',
    bottom: '0',
    zIndex: '20',
    width: '100%',
    ay: 'center',
    px: '100',
    py: '100',
    bg: 'surface',
    borderTop: '2px solid text',
    mdUpProps: { display: 'none' },
  },
  children: [
    placeLink(PLACES[0], true),
    placeLink(PLACES[1], true),
    { type: 'Column', props: { flex: '1 1 0', ax: 'center' }, children: [zomeButton('56px', 'top')] },
    placeLink(PLACES[2], true),
    placeLink(PLACES[3], true),
  ],
};

/**
 * On a laptop: the zome button in the bottom left corner and the corner Mementer in the right, held
 * to the bottom of the page's own area as it scrolls (sticky, not fixed: a fixed corner is the
 * window's, and would sit under whatever the host draws beside the space).
 */
const corners: SchemaNode = {
  type: 'Row',
  props: {
    display: 'none',
    position: 'sticky',
    bottom: '0',
    zIndex: '20',
    width: '100%',
    ax: 'between',
    ay: 'end',
    px: '24px',
    pb: '24px',
    pointerEvents: 'none',
    mdUpProps: { display: 'flex' },
  },
  children: [
    { type: 'Column', props: { pointerEvents: 'auto' }, children: [zomeButton('70px', 'top-start')] },
    { type: 'Column', props: { pointerEvents: 'auto' }, children: [cornerMementer] },
  ],
};

export const arkhiveSpace: TemplateSchema & { id: string } = {
  schemaVersion: 2,
  id: 'arkhive',
  meta: {
    name: 'Arkhive',
    description: 'A tale told in zomes: a map and timeline of what happened, today’s hand, your own, and Mementer time',
    icon: 'dot-outline',
    requires: {
      catalogs: { core: '^1' },
      functions: ['calendar'],
      modules: ['vis'],
      contracts: { navigation: '^0.5', 'view-state': '^0.3', 'space-settings': '^0.5', identity: '^0.5' },
    },
  },
  type: 'Column',
  props: { bg: 'page', minHeight: '100%', height: '100%', width: '100%', overflowY: 'auto' },
  children: [{ type: '$routes' }],
  routes: [
    {
      path: '/space/:spaceId',
      type: 'Column',
      props: { id: TOP_ID, width: '100%', flex: '1 0 auto', position: 'relative' },
      children: [
        header,
        { type: 'Column', props: { flex: '1 0 auto', width: '100%' }, children: [{ type: '$routes' }] },
        corners,
        tabBar,
      ],
      routes: [{ path: VIEWS_MARKER }],
    },
  ],
};
