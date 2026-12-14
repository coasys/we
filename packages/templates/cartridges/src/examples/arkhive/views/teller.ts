/**
 * Teller: what is waiting for a teller.
 *
 * A placeholder until the page is built: the route, its name and what will be on it.
 */
import { placeholderView } from './placeholder.ts';

export const tellerView = placeholderView({
  segment: 'teller',
  name: 'Teller',
  description: 'What is waiting for a teller',
  icon: 'gavel',
  plan: ['Zomes offered, to take in or return.', 'Edits asked for.', 'Chapters and cards to look after.'],
});
