/**
 * A Game: one Mementer Game as a table of Spins.
 *
 * A placeholder until the page is built: the route, its name and what will be on it.
 */
import { placeholderView } from './placeholder.ts';

export const gameView = placeholderView({
  segment: 'game',
  name: 'A Game',
  description: 'One Mementer Game as a table of Spins',
  icon: 'circles-three',
  plan: [
    'The Game’s Spins as piles; the Days out of time beside them.',
    'Pressing a pile opens the Spin (/spin?game=&spin=).',
  ],
});
