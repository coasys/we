/**
 * Years: the tale as tables of piles, one pile per year.
 *
 * A placeholder until the page is built: the route, its name and what will be on it.
 */
import { placeholderView } from './placeholder.ts';

export const yearsView = placeholderView({
  segment: 'years',
  name: 'Years',
  description: 'The tale as tables of piles, one pile per year',
  icon: 'squares-four',
  plan: [
    'A table of the decade’s years, each a pile of its zomes, the top card the one with most answers.',
    'Pressing a pile opens that year’s Games (/game?year=).',
  ],
});
