/**
 * The corner Mementer: today's disc, small, on a paper tile with a soft shadow in the bottom right
 * corner on a laptop, opening the Mementer page when pressed. It is the Mementer part itself at its
 * least detail (the day's Movements, what has passed, your play, the Move you are in, the moment
 * running out), so the corner and the page never disagree.
 */
import type { SchemaNode } from '@we/schema-shared';

import { mementer, NOW } from './mementer.ts';
import { goTo } from './ui.ts';
import { ZOMES_QUERY } from './zomes.ts';

/** What sits on the tile: the Mementer part, small. */
export const cornerDial: SchemaNode = {
  type: 'Column',
  props: { width: '58px', ax: 'center', ay: 'center' },
  $queries: { zomes: ZOMES_QUERY },
  children: [mementer('play', { focus: NOW, detail: 1, width: '58px' })],
};

/** The tile; the frame puts it in the bottom right corner from a laptop's width up. */
export const cornerMementer: SchemaNode = {
  type: 'we-button',
  props: {
    variant: 'bare',
    label: 'Mementer',
    onClick: goTo('~/mementer'),
    p: '6px',
    bg: 'surface',
    r: '18px',
    shadow: '0 2px 12px rgb(0 0 0 / 0.18)',
  },
  children: [cornerDial],
};
