/**
 * The corner Mementer: the small dial the shell keeps in the bottom right corner on a laptop, on a
 * paper tile with a soft shadow, opening the Mementer page when pressed.
 *
 * A stand-in until the Mementer part is built: the tile, the press and the place it sits are the
 * shell's; what is drawn inside it is the part's, and replaces the ring below (the same part drawn
 * small — see the Mementer view).
 */
import type { SchemaNode } from '@we/schema-shared';

import { circumpunct } from './marks.ts';
import { goTo } from './ui.ts';

/** What sits on the tile: the Mementer part, small. */
export const cornerDial: SchemaNode = {
  type: 'Column',
  props: { width: '64px', height: '64px', ax: 'center', ay: 'center' },
  children: [circumpunct({ width: '52px', ink: 'text' })],
};

/** The tile; the frame puts it in the bottom right corner from a laptop's width up. */
export const cornerMementer: SchemaNode = {
  type: 'we-button',
  props: {
    variant: 'bare',
    label: 'Mementer',
    onClick: goTo('~/mementer'),
    p: '200',
    bg: 'surface',
    r: '12px',
    shadow: '0 2px 12px rgb(0 0 0 / 0.16)',
  },
  children: [cornerDial],
};
