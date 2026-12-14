/**
 * A card: one physical card: both faces, its edition, who holds it and what it opens.
 *
 * A placeholder until the page is built: the route, its name and what will be on it.
 */
import { placeholderView } from './placeholder.ts';

export const cardView = placeholderView({
  segment: 'card',
  name: 'A card',
  description: 'One physical card: both faces, its edition, who holds it and what it opens',
  icon: 'cards',
  plan: [
    'Front and back, turning over.',
    'Serial, edition n of N, artist, made on, place.',
    'Who has held it, the latest first.',
    'What it opens: a zome, a person’s zomes or a span.',
    'With ?make=new: making a card.',
  ],
});
